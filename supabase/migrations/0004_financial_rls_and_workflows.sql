-- Phase 1B: least-privilege financial-table RLS and atomic payment workflows.
--
-- This migration is additive. Do not edit 0001_initial_schema.sql,
-- 0002_auth_workspace_foundation.sql or 0003_profile_upsert_id_grant.sql.
--
-- Product rules enforced here:
-- - Only a trusted payment-provider confirmation may set a payment to
--   'verified'. No client role and no function in this migration can set it.
-- - Customer submissions are evidence only and always land in 'pending_review'.
-- - Manual merchant decisions are labelled 'manually_confirmed' and create an
--   income transaction with source = 'manual'.
-- - Every workflow state change writes an audit_events row in the same
--   database transaction.
-- - Merchant-owned rows are scoped through merchants.owner_user_id =
--   auth.uid(), never through a client-supplied merchant_id alone.

-- ---------------------------------------------------------------------------
-- Table grants: authenticated least privilege, anon fully closed
-- ---------------------------------------------------------------------------
-- Revoke first (defense in depth against Supabase default privileges), then
-- grant only what each client role needs. Receipts stay completely closed to
-- client roles in this phase.
revoke all on table public.payment_requests from public, anon, authenticated;
revoke all on table public.payment_submissions from public, anon, authenticated;
revoke all on table public.receipts from public, anon, authenticated;
revoke all on table public.transactions from public, anon, authenticated;
revoke all on table public.audit_events from public, anon, authenticated;

-- Merchants can read their own payment requests and create new requests in
-- the initial 'created' state. Status transitions happen only through the
-- workflow functions below, so no UPDATE/DELETE grant is given.
-- public_code, id, status and timestamps are not client-writable: the
-- database defaults produce an unguessable public_code and status = 'created'.
grant select on table public.payment_requests to authenticated;
grant insert (merchant_id, description, amount_minor, currency, expires_at, created_by)
  on table public.payment_requests to authenticated;

-- Submissions are written only by the workflow function. Merchants (and the
-- submitting customer) may read rows permitted by RLS.
grant select on table public.payment_submissions to authenticated;

-- Transactions are created only by the review workflow function.
grant select on table public.transactions to authenticated;

-- Audit events are append-only and written only by workflow functions.
-- Client roles get SELECT (scoped by RLS) and never UPDATE or DELETE.
grant select on table public.audit_events to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security policies
-- ---------------------------------------------------------------------------
alter table public.payment_requests enable row level security;
alter table public.payment_submissions enable row level security;
alter table public.receipts enable row level security;
alter table public.transactions enable row level security;
alter table public.audit_events enable row level security;

-- payment_requests: merchant owners read and create only for their own
-- merchant workspace.
drop policy if exists "Merchant owners can read own payment requests" on public.payment_requests;
create policy "Merchant owners can read own payment requests"
on public.payment_requests
for select
to authenticated
using (
  exists (
    select 1
    from public.merchants m
    where m.id = payment_requests.merchant_id
      and m.owner_user_id = (select auth.uid())
  )
);

drop policy if exists "Merchant owners can create own payment requests" on public.payment_requests;
create policy "Merchant owners can create own payment requests"
on public.payment_requests
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and status = 'created'
  and exists (
    select 1
    from public.merchants m
    where m.id = payment_requests.merchant_id
      and m.owner_user_id = (select auth.uid())
  )
);

-- payment_submissions: a merchant owner can read submissions for their own
-- payment requests; a signed-in customer can read only submissions they made.
drop policy if exists "Merchant owners and customers can read submissions" on public.payment_submissions;
create policy "Merchant owners and customers can read submissions"
on public.payment_submissions
for select
to authenticated
using (
  customer_user_id = (select auth.uid())
  or exists (
    select 1
    from public.payment_requests pr
    join public.merchants m on m.id = pr.merchant_id
    where pr.id = payment_submissions.payment_request_id
      and m.owner_user_id = (select auth.uid())
  )
);

-- transactions: merchant owners can read only their own merchant's rows.
drop policy if exists "Merchant owners can read own transactions" on public.transactions;
create policy "Merchant owners can read own transactions"
on public.transactions
for select
to authenticated
using (
  exists (
    select 1
    from public.merchants m
    where m.id = transactions.merchant_id
      and m.owner_user_id = (select auth.uid())
  )
);

-- audit_events: SELECT only for the owning merchant. There is deliberately no
-- INSERT, UPDATE or DELETE policy and no client write grant: events are
-- append-only, written only by the security-definer workflow functions.
drop policy if exists "Merchant owners can read own audit events" on public.audit_events;
create policy "Merchant owners can read own audit events"
on public.audit_events
for select
to authenticated
using (
  exists (
    select 1
    from public.merchants m
    where m.id = audit_events.merchant_id
      and m.owner_user_id = (select auth.uid())
  )
);

-- ---------------------------------------------------------------------------
-- Workflow function 1: public payment request lookup
-- ---------------------------------------------------------------------------
-- Unguessable public_code lookup that returns only minimal payment
-- instructions. It never exposes merchant owner ids, submissions, evidence
-- paths, audit data or any other customer's rows.
create or replace function public.get_public_payment_request(p_public_code text)
returns table (
  public_code text,
  description text,
  amount_minor bigint,
  currency text,
  status text,
  expires_at timestamptz,
  merchant_display_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if p_public_code is null or btrim(p_public_code) = '' or char_length(btrim(p_public_code)) > 64 then
    return;
  end if;

  v_code := btrim(p_public_code);

  return query
  select
    pr.public_code::text,
    pr.description,
    pr.amount_minor,
    btrim(pr.currency::text),
    case
      when pr.status in ('created', 'submitted', 'pending_review')
        and pr.expires_at is not null
        and pr.expires_at <= now()
        then 'expired'
      else pr.status
    end,
    pr.expires_at,
    m.display_name
  from public.payment_requests pr
  join public.merchants m on m.id = pr.merchant_id
  where pr.public_code = v_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- Workflow function 2: customer payment reference submission
-- ---------------------------------------------------------------------------
-- Always stores the submission as 'pending_review', moves the request to
-- 'pending_review', normalizes provider/reference for uniqueness, and appends
-- an audit event in the same transaction. Evidence is never treated as proof
-- of settlement.
create or replace function public.submit_payment_reference(
  p_public_code text,
  p_provider_name text,
  p_transaction_reference text,
  p_submitted_amount_minor bigint,
  p_currency text default null,
  p_evidence_object_path text default null
)
returns table (
  submission_id uuid,
  status text,
  message text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_customer_user_id uuid;
  v_code text;
  v_provider text;
  v_reference text;
  v_evidence text;
  v_request_id uuid;
  v_merchant_id uuid;
  v_request_description text;
  v_request_amount bigint;
  v_request_currency text;
  v_request_status text;
  v_request_expires_at timestamptz;
  v_submission_id uuid;
begin
  -- Input validation at the server boundary.
  if p_public_code is null or btrim(p_public_code) = '' or char_length(btrim(p_public_code)) > 64 then
    raise exception 'a valid public code is required' using errcode = '22023';
  end if;
  v_code := btrim(p_public_code);

  if p_provider_name is null or btrim(p_provider_name) = '' then
    raise exception 'provider name is required' using errcode = '22023';
  end if;
  v_provider := lower(regexp_replace(btrim(p_provider_name), '\s+', ' ', 'g'));
  if char_length(v_provider) > 80 then
    raise exception 'provider name is too long' using errcode = '22023';
  end if;

  if p_transaction_reference is null or btrim(p_transaction_reference) = '' then
    raise exception 'transaction reference is required' using errcode = '22023';
  end if;
  v_reference := lower(regexp_replace(btrim(p_transaction_reference), '\s+', ' ', 'g'));
  if char_length(v_reference) > 120 then
    raise exception 'transaction reference is too long' using errcode = '22023';
  end if;

  if p_submitted_amount_minor is null or p_submitted_amount_minor <= 0 then
    raise exception 'submitted amount must be greater than zero' using errcode = '22023';
  end if;

  v_evidence := nullif(btrim(coalesce(p_evidence_object_path, '')), '');
  if v_evidence is not null
    and (
      char_length(v_evidence) > 512
      or position('..' in v_evidence) > 0
      or left(v_evidence, 1) = '/'
    ) then
    raise exception 'invalid evidence object path' using errcode = '22023';
  end if;

  -- Lock the request so concurrent submissions cannot race past the status
  -- checks below.
  select
    pr.id,
    pr.merchant_id,
    pr.description,
    pr.amount_minor,
    btrim(pr.currency::text),
    pr.status,
    pr.expires_at
  into
    v_request_id,
    v_merchant_id,
    v_request_description,
    v_request_amount,
    v_request_currency,
    v_request_status,
    v_request_expires_at
  from public.payment_requests pr
  where pr.public_code = v_code
  for update;

  if not found then
    raise exception 'payment request not found' using errcode = 'P0002';
  end if;

  if v_request_status = 'expired'
    or (
      v_request_status in ('created', 'submitted', 'pending_review')
      and v_request_expires_at is not null
      and v_request_expires_at <= now()
    ) then
    raise exception 'payment request has expired' using errcode = '22023';
  end if;

  if v_request_status in ('pending_review', 'submitted') then
    raise exception 'this payment request already has a submission awaiting review'
      using errcode = '55000';
  end if;

  if v_request_status <> 'created' then
    raise exception 'payment request is closed' using errcode = '55000';
  end if;

  if exists (
    select 1
    from public.payment_submissions s
    where s.payment_request_id = v_request_id
      and s.status in ('submitted', 'pending_review')
  ) then
    raise exception 'this payment request already has a submission awaiting review'
      using errcode = '55000';
  end if;

  if p_currency is not null and upper(btrim(p_currency)) <> v_request_currency then
    raise exception 'submitted currency does not match the payment request' using errcode = '22023';
  end if;

  -- The customer identity is derived from the verified session only. An
  -- authenticated user without a profile row still submits as an anonymous
  -- customer rather than failing the profile foreign key.
  v_uid := auth.uid();
  if v_uid is not null and exists (select 1 from public.profiles p where p.id = v_uid) then
    v_customer_user_id := v_uid;
  else
    v_customer_user_id := null;
  end if;

  -- Status is forced to 'pending_review'; the function never accepts a status
  -- argument and never writes 'verified'.
  begin
    insert into public.payment_submissions (
      payment_request_id,
      customer_user_id,
      provider_name,
      transaction_reference,
      evidence_object_path,
      submitted_amount_minor,
      currency,
      status
    )
    values (
      v_request_id,
      v_customer_user_id,
      v_provider,
      v_reference,
      v_evidence,
      p_submitted_amount_minor,
      v_request_currency,
      'pending_review'
    )
    returning id into v_submission_id;
  exception
    when unique_violation then
      raise exception 'that transaction reference has already been submitted' using errcode = '23505';
  end;

  update public.payment_requests pr
  set status = 'pending_review', updated_at = now()
  where pr.id = v_request_id;

  insert into public.audit_events (
    actor_user_id,
    merchant_id,
    entity_type,
    entity_id,
    action,
    previous_state,
    new_state,
    reason
  )
  values (
    v_uid,
    v_merchant_id,
    'payment_submission',
    v_submission_id,
    'payment_submission.submitted',
    jsonb_build_object('request_status', v_request_status),
    jsonb_build_object(
      'request_status', 'pending_review',
      'submission_status', 'pending_review',
      'provider_name', v_provider,
      'transaction_reference', v_reference,
      'submitted_amount_minor', p_submitted_amount_minor,
      'currency', v_request_currency
    ),
    null
  );

  return query
  select
    v_submission_id,
    'pending_review'::text,
    'Submission received and awaiting review.'::text;
end;
$$;

-- ---------------------------------------------------------------------------
-- Workflow function 3: merchant manual review
-- ---------------------------------------------------------------------------
-- Verifies merchant ownership via auth.uid(), allows only the explicit
-- transitions pending_review/submitted -> manually_confirmed | rejected,
-- rejects 'verified' (reserved for a trusted provider integration), creates
-- the income transaction with source = 'manual' on manual confirmation, and
-- appends an audit event in the same transaction.
create or replace function public.review_payment_submission(
  p_submission_id uuid,
  p_decision text,
  p_reason text default null
)
returns table (
  submission_id uuid,
  status text,
  request_status text,
  transaction_id uuid,
  message text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_reason text;
  v_submission_id uuid;
  v_submission_status text;
  v_submission_amount bigint;
  v_submission_currency text;
  v_request_id uuid;
  v_merchant_id uuid;
  v_request_description text;
  v_request_amount bigint;
  v_request_currency text;
  v_request_status text;
  v_merchant_owner uuid;
  v_next_request_status text;
  v_transaction_id uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'authentication is required to review a submission' using errcode = '28000';
  end if;

  if p_submission_id is null then
    raise exception 'a submission id is required' using errcode = '22023';
  end if;

  if p_decision is null or p_decision not in ('manually_confirmed', 'rejected') then
    raise exception
      'invalid review decision "%": only manually_confirmed or rejected are allowed; verified is reserved for payment-provider confirmation',
      coalesce(p_decision, '')
      using errcode = '22023';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is not null and char_length(v_reason) > 300 then
    raise exception 'review reason must be 300 characters or fewer' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and v_reason is null then
    raise exception 'a rejection reason is required' using errcode = '22023';
  end if;

  -- Lock the submission and its request in a fixed order so concurrent review
  -- attempts serialize cleanly.
  select
    s.id,
    s.status,
    s.submitted_amount_minor,
    btrim(s.currency::text),
    s.payment_request_id
  into
    v_submission_id,
    v_submission_status,
    v_submission_amount,
    v_submission_currency,
    v_request_id
  from public.payment_submissions s
  where s.id = p_submission_id
  for update;

  if not found then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;

  select
    pr.merchant_id,
    pr.description,
    pr.amount_minor,
    btrim(pr.currency::text),
    pr.status
  into
    v_merchant_id,
    v_request_description,
    v_request_amount,
    v_request_currency,
    v_request_status
  from public.payment_requests pr
  where pr.id = v_request_id
  for update;

  if not found then
    raise exception 'payment request not found' using errcode = 'P0002';
  end if;

  select m.owner_user_id
  into v_merchant_owner
  from public.merchants m
  where m.id = v_merchant_id;

  if not found or v_merchant_owner is null or v_merchant_owner <> v_uid then
    raise exception 'not authorized to review this submission' using errcode = '42501';
  end if;

  if v_submission_status not in ('submitted', 'pending_review') then
    raise exception 'invalid state transition: submission has already been reviewed'
      using errcode = '55000';
  end if;

  if v_request_status not in ('submitted', 'pending_review') then
    raise exception 'invalid state transition: payment request is not open for review'
      using errcode = '55000';
  end if;

  if p_decision = 'manually_confirmed' then
    if v_submission_amount is null or v_submission_amount <> v_request_amount then
      raise exception 'submitted amount does not match the payment request' using errcode = '22023';
    end if;
    if v_submission_currency is not null and v_submission_currency <> v_request_currency then
      raise exception 'submitted currency does not match the payment request' using errcode = '22023';
    end if;
    if v_reason is null then
      v_reason := 'Manually confirmed by merchant.';
    end if;
  end if;

  update public.payment_submissions s
  set
    status = p_decision,
    review_reason = v_reason,
    reviewed_by = v_uid,
    reviewed_at = now(),
    updated_at = now()
  where s.id = v_submission_id;

  if p_decision = 'manually_confirmed' then
    v_next_request_status := 'manually_confirmed';

    update public.payment_requests pr
    set status = v_next_request_status, updated_at = now()
    where pr.id = v_request_id;

    insert into public.transactions (
      merchant_id,
      owner_user_id,
      payment_submission_id,
      transaction_type,
      description,
      amount_minor,
      currency,
      occurred_at,
      source
    )
    values (
      v_merchant_id,
      v_merchant_owner,
      v_submission_id,
      'income',
      v_request_description,
      v_request_amount,
      v_request_currency,
      now(),
      'manual'
    )
    returning id into v_transaction_id;
  else
    if exists (
      select 1
      from public.payment_submissions s
      where s.payment_request_id = v_request_id
        and s.id <> v_submission_id
        and s.status in ('submitted', 'pending_review')
    ) then
      v_next_request_status := 'pending_review';
    else
      v_next_request_status := 'rejected';
    end if;

    update public.payment_requests pr
    set status = v_next_request_status, updated_at = now()
    where pr.id = v_request_id;
  end if;

  insert into public.audit_events (
    actor_user_id,
    merchant_id,
    entity_type,
    entity_id,
    action,
    previous_state,
    new_state,
    reason
  )
  values (
    v_uid,
    v_merchant_id,
    'payment_submission',
    v_submission_id,
    case
      when p_decision = 'manually_confirmed' then 'payment_submission.manually_confirmed'
      else 'payment_submission.rejected'
    end,
    jsonb_build_object(
      'submission_status', v_submission_status,
      'request_status', v_request_status
    ),
    jsonb_build_object(
      'submission_status', p_decision,
      'request_status', v_next_request_status,
      'transaction_id', v_transaction_id
    ),
    v_reason
  );

  return query
  select
    v_submission_id,
    p_decision::text,
    v_next_request_status,
    v_transaction_id,
    case
      when p_decision = 'manually_confirmed' then 'Submission manually confirmed.'::text
      else 'Submission rejected.'::text
    end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function execution privileges
-- ---------------------------------------------------------------------------
-- Functions are executable by PUBLIC by default (and by Supabase default
-- privileges), so revoke explicitly before granting the minimum required.
revoke all on function public.get_public_payment_request(text) from public, anon, authenticated;
grant execute on function public.get_public_payment_request(text) to anon, authenticated;

revoke all on function public.submit_payment_reference(text, text, text, bigint, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_payment_reference(text, text, text, bigint, text, text)
  to anon, authenticated;

revoke all on function public.review_payment_submission(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.review_payment_submission(uuid, text, text) to authenticated;
