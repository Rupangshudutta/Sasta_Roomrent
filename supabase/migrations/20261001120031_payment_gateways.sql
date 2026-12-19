-- 0031: gateway-agnostic payments (Paysharp, Cashfree, Zoho Payments) and owner payout details.
--
-- Payments: Razorpay is replaced by three gateways chosen by an admin
-- (platform_settings.payment_gateway). Every payment row records which gateway created it,
-- so an open order keeps reconciling on its own gateway after the admin switches.
-- The razorpay_* columns are renamed, never dropped: existing rows keep their data and are
-- tagged 'razorpay' (read-only history; no new Razorpay orders are created).
-- Rollback: supabase/rollbacks/20261001120031_payment_gateways.down.sql.
--
-- Owner payouts: an owner stores one payout method (bank account or UPI ID). The full account
-- number is encrypted by the server (AES-256-GCM, key in a Worker secret) before it reaches
-- the database, and the ciphertext column is not granted to the API roles at all. Writes go
-- through the server with the service role; the trigger below re-checks in Postgres that the
-- row belongs to an owner account.

-- ---------------------------------------------------------------------------
-- 1. Payments
-- ---------------------------------------------------------------------------
create type public.payment_gateway as enum ('razorpay', 'paysharp', 'cashfree', 'zoho');

alter table public.payments add column gateway public.payment_gateway;
update public.payments set gateway = 'razorpay' where gateway is null;
alter table public.payments alter column gateway set not null;

alter table public.payments rename column razorpay_order_id to gateway_order_id;
alter table public.payments rename column razorpay_payment_id to gateway_payment_id;
alter table public.payments rename column razorpay_signature to gateway_signature;
alter table public.payments rename constraint payments_razorpay_order_id_key to payments_gateway_order_id_key;
-- Payment ids are only unique within one gateway (Cashfree and Zoho both use numeric ids).
alter table public.payments drop constraint payments_razorpay_payment_id_key;
create unique index payments_gateway_payment_id_key on public.payments (gateway, gateway_payment_id);

-- Non-secret handles needed to reopen an open order (Cashfree payment_session_id, Zoho
-- payments_session_id, Paysharp UPI intent links). Never card data, never keys.
alter table public.payments add column checkout jsonb;

alter table public.payment_events add column gateway public.payment_gateway;
update public.payment_events set gateway = 'razorpay' where gateway is null;
alter table public.payment_events alter column gateway set not null;
alter table public.payment_events rename column razorpay_payment_id to gateway_payment_id;
alter table public.payment_events rename column razorpay_order_id to gateway_order_id;
alter index public.payment_events_order_idx rename to payment_events_gateway_order_idx;
-- Event ids come from each gateway, so they are unique per gateway.
alter table public.payment_events drop constraint payment_events_event_id_key;
alter table public.payment_events add constraint payment_events_gateway_event_key unique (gateway, event_id);

-- The admin's choice for NEW orders. Razorpay can never be chosen again.
alter table public.platform_settings
  add column payment_gateway public.payment_gateway not null default 'paysharp'
  constraint platform_settings_payment_gateway_check check (payment_gateway <> 'razorpay');

-- Notifications no longer name Razorpay.
create or replace function public.payments_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  prop_title text;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    select p.title into prop_title from public.bookings b join public.properties p on p.id = b.property_id where b.id = new.booking_id;
    perform public.notify_user(new.payee_id, 'system', 'Booking token received',
      format('The tenant paid the booking token for "%s".', coalesce(prop_title, 'your listing')),
      '/owner/bookings/' || new.booking_id::text);
    perform public.notify_user(new.payer_id, 'system', 'Payment confirmed',
      format('Your booking token for "%s" was received. Reference %s.', coalesce(prop_title, 'the listing'), coalesce(new.gateway_payment_id, new.gateway_order_id)),
      '/dashboard/bookings/' || new.booking_id::text);
  elsif new.status = 'refunded' and old.status is distinct from 'refunded' then
    perform public.notify_user(new.payer_id, 'system', 'Refund processed',
      'Your booking token refund has been processed. It can take 5-7 working days to reach your account.',
      '/dashboard/payments');
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Owner payout details
-- ---------------------------------------------------------------------------
create type public.payout_method as enum ('bank_account', 'upi');
create type public.payout_verification_status as enum ('unverified', 'verified', 'failed');

create table public.owner_payout_accounts (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  method public.payout_method not null,
  account_holder_name text not null check (char_length(account_holder_name) between 2 and 100),
  -- 'v1:<iv>:<ciphertext+tag>' (base64). Readable by the service role only.
  bank_account_ciphertext text check (bank_account_ciphertext is null or bank_account_ciphertext ~ '^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  bank_account_last4 text check (bank_account_last4 is null or bank_account_last4 ~ '^[0-9]{4}$'),
  bank_ifsc text check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  upi_vpa text check (upi_vpa is null or upi_vpa ~ '^[a-z0-9._-]{2,200}@[a-z][a-z0-9]{1,63}$'),
  verification_status public.payout_verification_status not null default 'unverified',
  verified_name text check (verified_name is null or char_length(verified_name) <= 200),
  verification_note text check (verification_note is null or char_length(verification_note) <= 300),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint owner_payout_accounts_method_fields check (
    (method = 'bank_account' and bank_account_ciphertext is not null and bank_account_last4 is not null
      and bank_ifsc is not null and upi_vpa is null)
    or
    (method = 'upi' and upi_vpa is not null and bank_account_ciphertext is null
      and bank_account_last4 is null and bank_ifsc is null)
  )
);

create trigger owner_payout_accounts_set_updated_at before update on public.owner_payout_accounts
  for each row execute function public.set_updated_at();

-- Only an active owner account can hold payout details, whoever writes the row.
create or replace function private.owner_payout_accounts_check_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles
     where id = new.owner_id and role = 'owner' and deleted_at is null
  ) then
    raise exception 'payout details can only be added to an owner account'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.owner_payout_accounts_check_owner() from public;

create trigger owner_payout_accounts_check_owner before insert or update of owner_id on public.owner_payout_accounts
  for each row execute function private.owner_payout_accounts_check_owner();

-- Deleting an account (0028 anonymises the profile) removes its payout details.
create or replace function private.profiles_drop_payout_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.owner_payout_accounts where owner_id = new.id;
  return new;
end;
$$;
revoke all on function private.profiles_drop_payout_on_delete() from public;

create trigger profiles_drop_payout_on_delete after update of deleted_at on public.profiles
  for each row when (new.deleted_at is not null and old.deleted_at is null)
  execute function private.profiles_drop_payout_on_delete();

alter table public.owner_payout_accounts enable row level security;

-- Column grants: the ciphertext is never readable through the API, even by its owner.
grant select (
  owner_id, method, account_holder_name, bank_account_last4, bank_ifsc, upi_vpa,
  verification_status, verified_name, verification_note, verified_at, created_at, updated_at
) on public.owner_payout_accounts to authenticated;
grant all on public.owner_payout_accounts to service_role;

create policy "owner_payout_accounts: owner or admin read" on public.owner_payout_accounts
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));
