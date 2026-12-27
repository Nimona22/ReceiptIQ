-- Milestone 2A: private evidence storage bucket and submission idempotency.
--
-- This migration is additive. Do not edit 0001_initial_schema.sql,
-- 0002_auth_workspace_foundation.sql, 0003_profile_upsert_id_grant.sql or
-- 0004_financial_rls_and_workflows.sql.
--
-- Product rules enforced here:
-- - Evidence files live in a private Supabase Storage bucket ('payment-evidence')
--   with no public or authenticated direct storage policies; server-side routes
--   mint short-lived signed upload/view URLs after authorization checks.
-- - Evidence is never proof of payment settlement. Customer submissions always
--   land in 'pending_review'.
-- - Idempotent retries with the same (payment_request_id, idempotency_key)
--   return the existing submission instead of failing or creating duplicates.

-- ---------------------------------------------------------------------------
-- Idempotency column, constraint, and partial unique index
-- ---------------------------------------------------------------------------
alter table public.payment_submissions
  add column if not exists idempotency_key text;

alter table public.payment_submissions
  drop constraint if exists payment_submissions_idempotency_key_chk;

alter table public.payment_submissions
  add constraint payment_submissions_idempotency_key_chk
  check (
    idempotency_key is null
    or (
      char_length(idempotency_key) between 1 and 128
      and idempotency_key ~ '^[A-Za-z0-9._:-]+$'
    )
  );

create unique index if not exists payment_submissions_request_idempotency_uq
on public.payment_submissions (payment_request_id, idempotency_key)
where idempotency_key is not null;

-- ---------------------------------------------------------------------------
-- Private Supabase Storage bucket: payment-evidence
-- ---------------------------------------------------------------------------
-- Guarded so local PostgreSQL / PGlite tests without the Supabase `storage`
-- schema continue to run cleanly. On Supabase projects, this creates or
-- hardens the private bucket (max 5 MiB, images + PDF only).
--
-- No anon/authenticated policies are granted on storage.objects for this
-- bucket: uploads and reads go exclusively through server-generated signed
-- URLs using the server-only SUPABASE_SECRET_KEY.
do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'storage'
      and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'payment-evidence',
      'payment-evidence',
      false,
      5242880,
      array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    )
    on conflict (id) do update
    set
      public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Update submit_payment_reference with optional p_idempotency_key
-- ---------------------------------------------------------------------------
-- Drop the previous 6-argument overload so calls with 6 arguments remain
-- unambiguous against the new 7-argument signature with default null.
drop function if exists public.submit_payment_reference(text, text, text, bigint, text, text);

create or replace function public.submit_payment_reference(
  p_public_code text,
  p_provider_name text,
  p_transaction_reference text,
  p_submitted_amount_minor bigint,
  p_currency text default null,
  p_evidence_object_path text default null,
  p_idempotency_key text default null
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
  v_idempotency_key text;
  v_request_id uuid;
  v_merchant_id uuid;
  v_request_description text;
  v_request_amount bigint;
  v_request_currency text;
  v_request_status text;
  v_request_expires_at timestamptz;
  v_existing_submission_id uuid;
  v_existing_status text;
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

  v_idempotency_key := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_idempotency_key is not null then
    if char_length(v_idempotency_key) > 128 then
      raise exception 'idempotency key is too long' using errcode = '22023';
    end if;
    if v_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then
      raise exception 'invalid idempotency key' using errcode = '22023';
    end if;
  end if;

  -- Lock the request so concurrent submissions and idempotent retries
  -- serialize cleanly.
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

  -- Idempotent retry check: scoped strictly to this payment_request_id so
  -- reusing a key across different requests never leaks another submission.
  if v_idempotency_key is not null then
    select s.id, s.status
    into v_existing_submission_id, v_existing_status
    from public.payment_submissions s
    where s.payment_request_id = v_request_id
      and s.idempotency_key = v_idempotency_key;

    if found then
      return query
      select
        v_existing_submission_id,
        v_existing_status,
        case
          when v_existing_status = 'pending_review' then 'Submission received and awaiting review.'::text
          else 'Submission already received.'::text
        end;
      return;
    end if;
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
      status,
      idempotency_key
    )
    values (
      v_request_id,
      v_customer_user_id,
      v_provider,
      v_reference,
      v_evidence,
      p_submitted_amount_minor,
      v_request_currency,
      'pending_review',
      v_idempotency_key
    )
    returning id into v_submission_id;
  exception
    when unique_violation then
      if v_idempotency_key is not null then
        select s.id, s.status
        into v_existing_submission_id, v_existing_status
        from public.payment_submissions s
        where s.payment_request_id = v_request_id
          and s.idempotency_key = v_idempotency_key;

        if found then
          return query
          select
            v_existing_submission_id,
            v_existing_status,
            case
              when v_existing_status = 'pending_review' then 'Submission received and awaiting review.'::text
              else 'Submission already received.'::text
            end;
          return;
        end if;
      end if;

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

-- Re-apply least-privilege execute grants for the new 7-argument signature.
revoke all on function public.submit_payment_reference(text, text, text, bigint, text, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_payment_reference(text, text, text, bigint, text, text, text)
  to anon, authenticated;
