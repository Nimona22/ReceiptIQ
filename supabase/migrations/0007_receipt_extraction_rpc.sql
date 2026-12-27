-- Milestone 4A: non-authoritative AI receipt extraction RPC.
--
-- This migration is additive. Do not edit 0001_initial_schema.sql through
-- 0006_receipts_and_manual_transactions.sql.
--
-- Product rules enforced here:
-- - AI extraction is optional and non-authoritative. This RPC can ONLY set
--   extraction_status to 'needs_review' or 'failed' — NEVER 'confirmed'.
-- - Human-confirmed receipts cannot be overwritten by an extraction result.
-- - Every extraction attempt writes an audit_events row in the same database
--   transaction.
-- - Extraction never creates transactions and never sets payment status.

create or replace function public.record_receipt_extraction_result(
  p_receipt_id uuid,
  p_extraction_status text,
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
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'authentication is required to record receipt extraction' using errcode = '28000';
  end if;

  if p_receipt_id is null then
    raise exception 'a receipt id is required' using errcode = '22023';
  end if;

  if p_extraction_status is null or p_extraction_status not in ('needs_review', 'failed') then
    raise exception 'extraction status must be needs_review or failed; confirmed requires human review'
      using errcode = '22023';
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

  if v_receipt.extraction_status = 'confirmed' then
    raise exception 'receipt has already been confirmed by a human reviewer' using errcode = '55000';
  end if;

  if p_extraction_status = 'needs_review' then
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

    update public.receipts r
    set
      merchant_label = v_merchant_label,
      receipt_date = p_receipt_date,
      total_minor = p_total_minor,
      currency = v_currency,
      extraction_status = 'needs_review',
      updated_at = now()
    where r.id = v_receipt.id
    returning * into v_updated;
  else
    -- Preserve any previously entered receipt fields when extraction fails.
    update public.receipts r
    set
      extraction_status = 'failed',
      updated_at = now()
    where r.id = v_receipt.id
    returning * into v_updated;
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
    v_receipt.merchant_id,
    'receipt',
    v_receipt.id,
    case
      when p_extraction_status = 'needs_review' then 'receipt.extraction_suggested'
      else 'receipt.extraction_failed'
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

revoke all on function public.record_receipt_extraction_result(uuid, text, text, date, bigint, text)
  from public, anon, authenticated;
grant execute on function public.record_receipt_extraction_result(uuid, text, text, date, bigint, text)
  to authenticated;
