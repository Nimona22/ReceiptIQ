-- Milestone 3A: receipts RLS, private receipt storage bucket, and atomic
-- RPCs for manual transactions and receipt field confirmation.
--
-- This migration is additive. Do not edit 0001_initial_schema.sql through
-- 0005_evidence_storage_and_idempotency.sql.
--
-- Product rules enforced here:
-- - Receipts and manual transactions are merchant-owned via
--   merchants.owner_user_id = (select auth.uid()).
-- - anon has zero access to receipts, transactions, and audit_events.
-- - Direct UPDATE/DELETE on receipts and transactions remain revoked for client
--   roles; edits/confirmations and manual transaction inserts run through
--   atomic security-definer workflow RPCs that append audit_events in the same
--   database transaction.
-- - Receipt uploads live in the private 'receipt-uploads' bucket with no
--   direct anon/authenticated storage policies.

-- ---------------------------------------------------------------------------
-- Receipts indexes and integrity constraints
-- ---------------------------------------------------------------------------
create index if not exists receipts_merchant_created_idx
  on public.receipts(merchant_id, created_at desc);

alter table public.receipts
  drop constraint if exists receipts_total_minor_positive_chk;

alter table public.receipts
  add constraint receipts_total_minor_positive_chk
  check (total_minor is null or total_minor > 0);

alter table public.receipts
  drop constraint if exists receipts_storage_object_path_chk;

alter table public.receipts
  add constraint receipts_storage_object_path_chk
  check (
    char_length(storage_object_path) between 1 and 512
    and position('..' in storage_object_path) = 0
    and left(storage_object_path, 1) <> '/'
  );

-- ---------------------------------------------------------------------------
-- Receipts least-privilege grants and Row Level Security policies
-- ---------------------------------------------------------------------------
revoke all on table public.receipts from public, anon, authenticated;

-- Merchants can read their own receipts and insert new receipt metadata in the
-- initial 'not_started' state. Field edits/confirmation go through
-- confirm_receipt_fields() so every change is audited atomically.
grant select on table public.receipts to authenticated;
grant insert (merchant_id, owner_user_id, storage_object_path, merchant_label, receipt_date, total_minor, currency)
  on table public.receipts to authenticated;

alter table public.receipts enable row level security;

drop policy if exists "Merchant owners can read own receipts" on public.receipts;
create policy "Merchant owners can read own receipts"
on public.receipts
for select
to authenticated
using (
  exists (
    select 1
    from public.merchants m
    where m.id = receipts.merchant_id
      and m.owner_user_id = (select auth.uid())
  )
);

drop policy if exists "Merchant owners can create own receipts" on public.receipts;
create policy "Merchant owners can create own receipts"
on public.receipts
for insert
to authenticated
with check (
  owner_user_id = (select auth.uid())
  and merchant_id is not null
  and extraction_status = 'not_started'
  and exists (
    select 1
    from public.merchants m
    where m.id = receipts.merchant_id
      and m.owner_user_id = (select auth.uid())
  )
);

-- ---------------------------------------------------------------------------
-- Private Supabase Storage bucket: receipt-uploads
-- ---------------------------------------------------------------------------
-- Guarded so local PostgreSQL / PGlite tests without Supabase's `storage`
-- schema continue to run cleanly.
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
      'receipt-uploads',
      'receipt-uploads',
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
-- Workflow function: create_manual_transaction
-- ---------------------------------------------------------------------------
create or replace function public.create_manual_transaction(
  p_transaction_type text,
  p_description text,
  p_amount_minor bigint,
  p_currency text,
  p_category text default null,
  p_occurred_at timestamptz default null
)
returns table (
  id uuid,
  merchant_id uuid,
  owner_user_id uuid,
  payment_submission_id uuid,
  receipt_id uuid,
  transaction_type text,
  description text,
  category text,
  amount_minor bigint,
  currency text,
  occurred_at timestamptz,
  source text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_merchant_id uuid;
  v_type text;
  v_description text;
  v_currency text;
  v_category text;
  v_occurred_at timestamptz;
  v_tx public.transactions%rowtype;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'authentication is required to create a transaction' using errcode = '28000';
  end if;

  select m.id
  into v_merchant_id
  from public.merchants m
  where m.owner_user_id = v_uid;

  if not found then
    raise exception 'not authorized: merchant workspace is required' using errcode = '42501';
  end if;

  v_type := lower(btrim(coalesce(p_transaction_type, '')));
  if v_type not in ('income', 'expense') then
    raise exception 'transaction type must be income or expense' using errcode = '22023';
  end if;

  v_description := btrim(coalesce(p_description, ''));
  if v_description = '' then
    raise exception 'description is required' using errcode = '22023';
  end if;
  if char_length(v_description) > 200 then
    raise exception 'description must be 200 characters or fewer' using errcode = '22023';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'amount must be greater than zero' using errcode = '22023';
  end if;

  v_currency := upper(btrim(coalesce(p_currency, '')));
  if v_currency !~ '^[A-Z]{3}$' then
    raise exception 'currency must be a 3-letter uppercase ISO code' using errcode = '22023';
  end if;

  v_category := nullif(btrim(coalesce(p_category, '')), '');
  if v_category is not null and char_length(v_category) > 80 then
    raise exception 'category must be 80 characters or fewer' using errcode = '22023';
  end if;

  v_occurred_at := coalesce(p_occurred_at, now());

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
    v_merchant_id,
    v_uid,
    null,
    null,
    v_type,
    v_description,
    v_category,
    p_amount_minor,
    v_currency,
    v_occurred_at,
    'manual'
  )
  returning * into v_tx;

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
    'transaction',
    v_tx.id,
    'transaction.manual_created',
    null,
    jsonb_build_object(
      'transaction_type', v_tx.transaction_type,
      'description', v_tx.description,
      'category', v_tx.category,
      'amount_minor', v_tx.amount_minor,
      'currency', btrim(v_tx.currency::text),
      'occurred_at', v_tx.occurred_at,
      'source', v_tx.source
    ),
    null
  );

  return query
  select
    v_tx.id,
    v_tx.merchant_id,
    v_tx.owner_user_id,
    v_tx.payment_submission_id,
    v_tx.receipt_id,
    v_tx.transaction_type,
    v_tx.description,
    v_tx.category,
    v_tx.amount_minor,
    btrim(v_tx.currency::text),
    v_tx.occurred_at,
    v_tx.source,
    v_tx.created_at,
    v_tx.updated_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Workflow function: confirm_receipt_fields
-- ---------------------------------------------------------------------------
create or replace function public.confirm_receipt_fields(
  p_receipt_id uuid,
  p_merchant_label text default null,
  p_receipt_date date default null,
  p_total_minor bigint default null,
  p_currency text default null
)
returns table (
  id uuid,
  merchant_id uuid,
  owner_user_id uuid,
  storage_object_path text,
  merchant_label text,
  receipt_date date,
  total_minor bigint,
  currency text,
  extraction_status text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_receipt public.receipts%rowtype;
  v_updated public.receipts%rowtype;
  v_merchant_owner uuid;
  v_merchant_label text;
  v_currency text;
  v_next_status text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'authentication is required to update a receipt' using errcode = '28000';
  end if;

  if p_receipt_id is null then
    raise exception 'a receipt id is required' using errcode = '22023';
  end if;

  select *
  into v_receipt
  from public.receipts r
  where r.id = p_receipt_id
  for update;

  if not found then
    raise exception 'receipt not found' using errcode = 'P0002';
  end if;

  select m.owner_user_id
  into v_merchant_owner
  from public.merchants m
  where m.id = v_receipt.merchant_id;

  if not found or v_merchant_owner is null or v_merchant_owner <> v_uid then
    raise exception 'not authorized to update this receipt' using errcode = '42501';
  end if;

  v_merchant_label := nullif(btrim(coalesce(p_merchant_label, '')), '');
  if v_merchant_label is not null and char_length(v_merchant_label) > 160 then
    raise exception 'merchant label must be 160 characters or fewer' using errcode = '22023';
  end if;

  if p_total_minor is not null and p_total_minor <= 0 then
    raise exception 'total amount must be greater than zero' using errcode = '22023';
  end if;

  v_currency := nullif(upper(btrim(coalesce(p_currency, ''))), '');
  if v_currency is not null and v_currency !~ '^[A-Z]{3}$' then
    raise exception 'currency must be a 3-letter uppercase ISO code' using errcode = '22023';
  end if;

  if p_total_minor is not null and v_currency is null then
    raise exception 'currency is required when total amount is provided' using errcode = '22023';
  end if;

  if v_merchant_label is not null
    and p_receipt_date is not null
    and p_total_minor is not null
    and v_currency is not null then
    v_next_status := 'confirmed';
  else
    v_next_status := 'needs_review';
  end if;

  update public.receipts r
  set
    merchant_label = v_merchant_label,
    receipt_date = p_receipt_date,
    total_minor = p_total_minor,
    currency = v_currency,
    extraction_status = v_next_status,
    updated_at = now()
  where r.id = v_receipt.id
  returning * into v_updated;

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
    v_receipt.merchant_id,
    'receipt',
    v_receipt.id,
    case
      when v_next_status = 'confirmed' then 'receipt.fields_confirmed'
      else 'receipt.fields_updated'
    end,
    jsonb_build_object(
      'merchant_label', v_receipt.merchant_label,
      'receipt_date', v_receipt.receipt_date,
      'total_minor', v_receipt.total_minor,
      'currency', case when v_receipt.currency is null then null else btrim(v_receipt.currency::text) end,
      'extraction_status', v_receipt.extraction_status
    ),
    jsonb_build_object(
      'merchant_label', v_updated.merchant_label,
      'receipt_date', v_updated.receipt_date,
      'total_minor', v_updated.total_minor,
      'currency', case when v_updated.currency is null then null else btrim(v_updated.currency::text) end,
      'extraction_status', v_updated.extraction_status
    ),
    null
  );

  return query
  select
    v_updated.id,
    v_updated.merchant_id,
    v_updated.owner_user_id,
    v_updated.storage_object_path,
    v_updated.merchant_label,
    v_updated.receipt_date,
    v_updated.total_minor,
    case when v_updated.currency is null then null else btrim(v_updated.currency::text) end,
    v_updated.extraction_status,
    v_updated.created_at,
    v_updated.updated_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function execution privileges
-- ---------------------------------------------------------------------------
revoke all on function public.create_manual_transaction(text, text, bigint, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.create_manual_transaction(text, text, bigint, text, text, timestamptz)
  to authenticated;

revoke all on function public.confirm_receipt_fields(uuid, text, date, bigint, text)
  from public, anon, authenticated;
grant execute on function public.confirm_receipt_fields(uuid, text, date, bigint, text)
  to authenticated;
