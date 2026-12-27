-- Milestone 5 (Sandbox foundation): provider webhook verification and replay protection.
--
-- This migration is additive. Do not edit 0001_initial_schema.sql through
-- 0007_receipt_extraction_rpc.sql.
--
-- Product & security rules enforced here:
-- - Only an authenticated, signature-verified server webhook running as
--   service_role may call verify_payment_submission_from_provider() and set
--   payment_submissions.status / payment_requests.status to 'verified'.
-- - anon and authenticated have ZERO privileges on provider_webhook_events and
--   ZERO execute privileges on verify_payment_submission_from_provider().
-- - Replays with the same (provider_name, provider_event_id) and payload hash
--   return the existing result idempotently without duplicating transactions or
--   audit events. Reusing an event id with a different payload hash fails closed.
-- - Settlement verification requires settlement_state = 'settled', exact
--   amount_minor match, exact ISO currency match, and an open reviewable
--   submission/request.

-- ---------------------------------------------------------------------------
-- Webhook idempotency table (service_role only)
-- ---------------------------------------------------------------------------
create table if not exists public.provider_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider_name text not null,
  provider_event_id text not null,
  submission_id uuid not null references public.payment_submissions(id),
  payload_hash text not null,
  processed_at timestamptz not null default now(),
  constraint provider_webhook_events_provider_event_uq unique (provider_name, provider_event_id),
  constraint provider_webhook_events_provider_name_chk check (char_length(btrim(provider_name)) between 1 and 80),
  constraint provider_webhook_events_event_id_chk check (char_length(btrim(provider_event_id)) between 1 and 160),
  constraint provider_webhook_events_payload_hash_chk check (payload_hash ~ '^[0-9a-f]{64}$')
);

create index if not exists provider_webhook_events_submission_idx
  on public.provider_webhook_events(submission_id, processed_at desc);

alter table public.provider_webhook_events enable row level security;

revoke all on table public.provider_webhook_events from public, anon, authenticated;
grant select, insert on table public.provider_webhook_events to service_role;

-- ---------------------------------------------------------------------------
-- Privileged verification RPC (service_role ONLY)
-- ---------------------------------------------------------------------------
create or replace function public.verify_payment_submission_from_provider(
  p_provider_name text,
  p_provider_event_id text,
  p_submission_id uuid,
  p_amount_minor bigint,
  p_currency text,
  p_settlement_state text,
  p_provider_reference text default null,
  p_payload_hash text default null
)
returns table (
  submission_id uuid,
  status text,
  request_status text,
  transaction_id uuid,
  event_id uuid,
  idempotent_replay boolean,
  message text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_provider text;
  v_event_id text;
  v_currency text;
  v_settlement_state text;
  v_provider_ref text;
  v_payload_hash text;
  v_existing_event public.provider_webhook_events%rowtype;
  v_submission public.payment_submissions%rowtype;
  v_request public.payment_requests%rowtype;
  v_merchant_owner uuid;
  v_tx_id uuid;
  v_new_event_id uuid;
begin
  -- Validate inputs strictly.
  v_provider := lower(btrim(coalesce(p_provider_name, '')));
  if v_provider = '' or char_length(v_provider) > 80 then
    raise exception 'provider name is required' using errcode = '22023';
  end if;

  v_event_id := btrim(coalesce(p_provider_event_id, ''));
  if v_event_id = '' or char_length(v_event_id) > 160 then
    raise exception 'provider event id is required' using errcode = '22023';
  end if;

  if p_submission_id is null then
    raise exception 'a submission id is required' using errcode = '22023';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'amount must be greater than zero' using errcode = '22023';
  end if;

  v_currency := upper(btrim(coalesce(p_currency, '')));
  if v_currency !~ '^[A-Z]{3}$' then
    raise exception 'currency must be a 3-letter uppercase ISO code' using errcode = '22023';
  end if;

  v_settlement_state := lower(btrim(coalesce(p_settlement_state, '')));
  v_provider_ref := nullif(btrim(coalesce(p_provider_reference, '')), '');
  if v_provider_ref is not null and char_length(v_provider_ref) > 120 then
    raise exception 'provider reference is too long' using errcode = '22023';
  end if;

  v_payload_hash := lower(btrim(coalesce(p_payload_hash, '')));
  if v_payload_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'a valid sha-256 payload hash is required' using errcode = '22023';
  end if;

  -- Idempotency check (serialize concurrent replays for the same event key).
  perform pg_advisory_xact_lock(hashtextextended(v_provider || ':' || v_event_id, 0));

  select *
  into v_existing_event
  from public.provider_webhook_events e
  where e.provider_name = v_provider
    and e.provider_event_id = v_event_id;

  if found then
    if v_existing_event.payload_hash <> v_payload_hash then
      raise exception 'webhook event id was already processed with a different payload'
        using errcode = '55000';
    end if;

    select *
    into v_submission
    from public.payment_submissions s
    where s.id = v_existing_event.submission_id;

    select *
    into v_request
    from public.payment_requests pr
    where pr.id = v_submission.payment_request_id;

    select t.id
    into v_tx_id
    from public.transactions t
    where t.payment_submission_id = v_submission.id
      and t.source = 'payment_provider'
    order by t.created_at desc
    limit 1;

    return query
    select
      v_submission.id,
      v_submission.status,
      v_request.status,
      v_tx_id,
      v_existing_event.id,
      true,
      'Webhook event already processed.'::text;
    return;
  end if;

  -- Only settled provider confirmations may mark a payment verified.
  if v_settlement_state <> 'settled' then
    raise exception 'settlement state must be settled to verify payment'
      using errcode = '22023';
  end if;

  -- Lock submission and request in a fixed order to serialize against manual review.
  select *
  into v_submission
  from public.payment_submissions s
  where s.id = p_submission_id
  for update;

  if not found then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;

  select *
  into v_request
  from public.payment_requests pr
  where pr.id = v_submission.payment_request_id
  for update;

  if not found then
    raise exception 'payment request not found' using errcode = 'P0002';
  end if;

  select m.owner_user_id
  into v_merchant_owner
  from public.merchants m
  where m.id = v_request.merchant_id;

  if not found or v_merchant_owner is null then
    raise exception 'merchant workspace not found' using errcode = 'P0002';
  end if;

  if v_submission.status not in ('submitted', 'pending_review') then
    raise exception 'invalid state transition: submission is not open for provider verification'
      using errcode = '55000';
  end if;

  if v_request.status not in ('submitted', 'pending_review') then
    raise exception 'invalid state transition: payment request is not open for provider verification'
      using errcode = '55000';
  end if;

  if p_amount_minor <> v_request.amount_minor then
    raise exception 'provider amount does not match the payment request'
      using errcode = '22023';
  end if;

  if v_currency <> btrim(v_request.currency::text) then
    raise exception 'provider currency does not match the payment request'
      using errcode = '22023';
  end if;

  update public.payment_submissions s
  set
    status = 'verified',
    review_reason = format('Verified by %s webhook event %s.', v_provider, v_event_id),
    reviewed_by = null,
    reviewed_at = now(),
    updated_at = now()
  where s.id = v_submission.id;

  update public.payment_requests pr
  set
    status = 'verified',
    updated_at = now()
  where pr.id = v_request.id;

  insert into public.transactions (
    merchant_id,
    owner_user_id,
    payment_submission_id,
    receipt_id,
    transaction_type,
    description,
    category,
    amount_minor,
    currency,
    occurred_at,
    source
  )
  values (
    v_request.merchant_id,
    v_merchant_owner,
    v_submission.id,
    null,
    'income',
    v_request.description,
    null,
    v_request.amount_minor,
    btrim(v_request.currency::text),
    now(),
    'payment_provider'
  )
  returning id into v_tx_id;

  insert into public.provider_webhook_events (
    provider_name,
    provider_event_id,
    submission_id,
    payload_hash
  )
  values (
    v_provider,
    v_event_id,
    v_submission.id,
    v_payload_hash
  )
  returning id into v_new_event_id;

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
    null,
    v_request.merchant_id,
    'payment_submission',
    v_submission.id,
    'payment_submission.provider_verified',
    jsonb_build_object(
      'submission_status', v_submission.status,
      'request_status', v_request.status
    ),
    jsonb_build_object(
      'submission_status', 'verified',
      'request_status', 'verified',
      'transaction_id', v_tx_id,
      'provider_name', v_provider,
      'provider_event_id', v_event_id,
      'provider_reference', v_provider_ref
    ),
    format('Verified by %s webhook (sandbox/provider settlement confirmed).', v_provider)
  );

  return query
  select
    v_submission.id,
    'verified'::text,
    'verified'::text,
    v_tx_id,
    v_new_event_id,
    false,
    'Submission verified by payment provider webhook.'::text;
end;
$$;

-- Restrict execution strictly to service_role (never public, anon, or authenticated).
revoke all on function public.verify_payment_submission_from_provider(text, text, uuid, bigint, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.verify_payment_submission_from_provider(text, text, uuid, bigint, text, text, text, text)
  to service_role;
