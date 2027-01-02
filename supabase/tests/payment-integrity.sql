-- Run the same transaction against PGlite and a fresh local Supabase database.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  shop uuid;
  code text;
  evidence text;
  foreign_code text;
  before_rejected jsonb;
  submission uuid;
  retry record;
begin
  insert into auth.users (id, email) values
    (owner_id, 'owner@ci.example.test'), (other_id, 'other@ci.example.test');
  insert into public.profiles (id) values (owner_id), (other_id);
  insert into public.merchants (owner_user_id, display_name) values (other_id, 'Second shop');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.merchants (owner_user_id, display_name) values (owner_id, 'First shop')
    returning id into shop;
  insert into public.payment_requests (merchant_id, description, amount_minor, created_by)
    values (shop, 'Fictional sale', 12501, owner_id) returning public_code into code;
  evidence := 'requests/' || code || '/' || gen_random_uuid() || '.png';
  insert into public.payment_requests (merchant_id, description, amount_minor, created_by)
    values (shop, 'Another fictional sale', 12501, owner_id) returning public_code into foreign_code;

  reset role;
  select jsonb_build_object(
    'requests', (select jsonb_agg(to_jsonb(r) order by id) from public.payment_requests r),
    'submissions', (select jsonb_agg(to_jsonb(s) order by id) from public.payment_submissions s),
    'transactions', (select jsonb_agg(to_jsonb(t) order by id) from public.transactions t),
    'audits', (select jsonb_agg(to_jsonb(a) order by id) from public.audit_events a)
  ) into before_rejected;

  set local role anon;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.submit_payment_reference(code, 'Test', 'CI-FOREIGN', 12501, 'ETB',
      'requests/' || foreign_code || '/' || gen_random_uuid() || '.png', 'ci-foreign');
    raise exception 'Public RPC accepted evidence belonging to another request';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  if before_rejected is distinct from jsonb_build_object(
    'requests', (select jsonb_agg(to_jsonb(r) order by id) from public.payment_requests r),
    'submissions', (select jsonb_agg(to_jsonb(s) order by id) from public.payment_submissions s),
    'transactions', (select jsonb_agg(to_jsonb(t) order by id) from public.transactions t),
    'audits', (select jsonb_agg(to_jsonb(a) order by id) from public.audit_events a)
  ) then
    raise exception 'Rejected foreign evidence changed financial or audit records';
  end if;

  set local role anon;
  select submission_id into strict submission from public.submit_payment_reference(
    code, 'Test', 'CI-001', 12501, 'ETB', evidence, 'ci-retry');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', other_id::text, true);
  if exists (select from public.payment_requests where public_code = code)
    or exists (select from public.payment_submissions where id = submission) then
    raise exception 'Another merchant can read the request or its evidence';
  end if;
  begin
    perform public.review_payment_submission(submission, 'manually_confirmed', null);
    raise exception 'Another merchant could approve the payment';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  if not exists (select from public.payment_submissions where id = submission
      and status = 'pending_review' and evidence_object_path = evidence)
    or exists (select from public.transactions where payment_submission_id = submission) then
    raise exception 'Evidence must stay pending without recording income';
  end if;
  begin
    perform public.review_payment_submission(submission, 'verified', null);
    raise exception 'Manual review accepted provider verification';
  exception when invalid_parameter_value then null;
  end;
  perform public.review_payment_submission(submission, 'manually_confirmed', null);
  begin
    perform public.review_payment_submission(submission, 'manually_confirmed', null);
    raise exception 'Repeated review succeeded';
  exception when object_not_in_prerequisite_state then null;
  end;

  set local role anon;
  perform set_config('request.jwt.claim.sub', '', true);
  select * into strict retry from public.submit_payment_reference(
    code, 'Test', 'CI-001', 12501, 'ETB', evidence, 'ci-retry');
  if retry.submission_id is distinct from submission or retry.status is distinct from 'manually_confirmed' then
    raise exception 'Retry did not return the original manual decision';
  end if;

  reset role;
  if not exists (select from public.transactions where merchant_id = shop
      having count(*) = 1 and sum(amount_minor) = 12501 and bool_and(
        payment_submission_id is not distinct from submission and currency = 'ETB'
        and transaction_type = 'income' and source = 'manual')) then
    raise exception 'Expected one manual income of exactly 125.01 ETB';
  end if;
  if (select array_agg(action order by action) from public.audit_events
      where merchant_id = shop and entity_id = submission) is distinct from
      array['payment_submission.manually_confirmed', 'payment_submission.submitted'] then
    raise exception 'Expected exactly one submission and one manual decision in the audit log';
  end if;
end;
$$;
rollback;
