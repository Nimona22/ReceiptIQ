-- ReceiptIQ initial schema. Review and apply in a Supabase development project.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'customer' check (role in ('merchant','customer','admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.merchants (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.profiles(id),
  display_name text not null,
  business_type text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id),
  public_code text not null unique default encode(gen_random_bytes(16), 'hex'),
  description text not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'ETB',
  status text not null default 'created' check (status in ('created','submitted','pending_review','verified','manually_confirmed','rejected','expired','cancelled')),
  expires_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_submissions (
  id uuid primary key default gen_random_uuid(),
  payment_request_id uuid not null references public.payment_requests(id),
  customer_user_id uuid references public.profiles(id),
  provider_name text,
  transaction_reference text,
  evidence_object_path text,
  submitted_amount_minor bigint,
  currency char(3),
  status text not null default 'pending_review' check (status in ('submitted','pending_review','verified','manually_confirmed','rejected')),
  review_reason text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists payment_submissions_provider_reference_uq
on public.payment_submissions (provider_name, transaction_reference)
where provider_name is not null and transaction_reference is not null;

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid references public.merchants(id),
  owner_user_id uuid not null references public.profiles(id),
  storage_object_path text not null,
  merchant_label text,
  receipt_date date,
  total_minor bigint,
  currency char(3),
  extraction_status text not null default 'not_started' check (extraction_status in ('not_started','processing','needs_review','confirmed','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid references public.merchants(id),
  owner_user_id uuid not null references public.profiles(id),
  payment_submission_id uuid references public.payment_submissions(id),
  receipt_id uuid references public.receipts(id),
  transaction_type text not null check (transaction_type in ('income','expense')),
  description text not null,
  category text,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  occurred_at timestamptz not null,
  source text not null check (source in ('manual','receipt','payment_provider')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.profiles(id),
  merchant_id uuid references public.merchants(id),
  entity_type text not null,
  entity_id uuid not null,
  action text not null,
  previous_state jsonb,
  new_state jsonb,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists merchants_owner_idx on public.merchants(owner_user_id);
create index if not exists payment_requests_merchant_status_idx on public.payment_requests(merchant_id, status, created_at desc);
create index if not exists payment_submissions_request_idx on public.payment_submissions(payment_request_id, created_at desc);
create index if not exists transactions_merchant_date_idx on public.transactions(merchant_id, occurred_at desc);
create index if not exists receipts_owner_date_idx on public.receipts(owner_user_id, receipt_date desc);

-- Enable RLS. Policies are intentionally restrictive until role/membership flows
-- are implemented and tested. Do not disable RLS to make the app "work".
alter table public.profiles enable row level security;
alter table public.merchants enable row level security;
alter table public.payment_requests enable row level security;
alter table public.payment_submissions enable row level security;
alter table public.receipts enable row level security;
alter table public.transactions enable row level security;
alter table public.audit_events enable row level security;

-- Profile access is intentionally narrow.
create policy "Users can read own profile" on public.profiles
for select to authenticated using (id = (select auth.uid()));

create policy "Users can update own profile" on public.profiles
for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- Profile authorization: users may create their own default-customer profile and
-- edit only display_name. They cannot assign or promote their own role.
create policy "Users can create own profile" on public.profiles
for insert to authenticated
with check (id = (select auth.uid()));

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant insert (id, display_name) on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

-- Financial tables intentionally have no client grants/policies yet. Add them
-- only with the matching merchant/customer ownership model and RLS tests.

