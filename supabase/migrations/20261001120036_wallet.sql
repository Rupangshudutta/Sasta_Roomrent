-- 0036: Wallet for referral rewards (issue #46).
--
-- Rules (decided by the product owner, Dec 20 2026):
--   * An approved referral reward goes into the referrer's wallet, not to a bank payout.
--   * Room seekers (role 'tenant') spend it on a booking token: at most
--     platform_settings.wallet_seeker_spend_cap per payment (default 100 INR), and the token
--     always keeps a UPI part, so the cap must stay below the token amount. They never withdraw cash.
--   * Owners pay nothing on the site, so they withdraw to bank or UPI: between
--     wallet_owner_min_withdraw and wallet_owner_withdraw_cap per withdrawal (default 50 to 100).
--   * Partners withdraw any amount up to their whole balance, from referral_min_payout (500).
--   * A withdrawal is paid by hand by an admin, who then records the UTR, or rejects it (the
--     money goes back to the wallet).
--   * The wallet part of a token always goes back to the wallet when the booking is cancelled
--     or rejected, or the token is refunded. The owner is owed the full token either way.
--   * No expiry. Admins can credit or debit by hand with a reason, and freeze a wallet.
--
-- Design: `wallets` holds one balance per person; `wallet_entries` is an append-only ledger of
-- every change. All changes go through private.wallet_post(), which locks the wallet row, so
-- two spends or withdrawals at the same moment cannot both use the same money. The app never
-- writes these tables; it calls the RPCs below or inserts a payment row (service role), whose
-- triggers move the money.

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------
alter table public.platform_settings
  add column wallet_enabled boolean not null default true,
  add column wallet_seeker_spend_cap numeric(10, 2) not null default 100.00
    check (wallet_seeker_spend_cap between 0 and 100000),
  add column wallet_owner_withdraw_cap numeric(10, 2) not null default 100.00
    check (wallet_owner_withdraw_cap between 0 and 100000),
  add column wallet_owner_min_withdraw numeric(10, 2) not null default 50.00
    check (wallet_owner_min_withdraw between 1 and 100000);

-- A live token below the default cap would break the rule below: keep the cap under it.
update public.platform_settings
   set wallet_seeker_spend_cap = least(wallet_seeker_spend_cap, greatest(booking_token_amount - 1, 0))
 where booking_token_amount > 0 and wallet_seeker_spend_cap >= booking_token_amount;

alter table public.platform_settings
  add constraint platform_settings_wallet_cap_below_token
    check (booking_token_amount = 0 or wallet_seeker_spend_cap < booking_token_amount),
  add constraint platform_settings_wallet_owner_range
    check (wallet_owner_min_withdraw <= wallet_owner_withdraw_cap);

comment on column public.platform_settings.wallet_enabled is
  'Off: nobody can spend or withdraw wallet money. Approved rewards still go into wallets.';
comment on column public.platform_settings.wallet_seeker_spend_cap is
  'Most a room seeker can use from the wallet on one booking token. Always below the token.';
comment on column public.platform_settings.referral_min_payout is
  'Smallest withdrawal a partner can ask for (since 0036; before, the referral payout minimum).';

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create type public.wallet_entry_kind as enum (
  'reward',              -- approved referral reward (+)
  'reward_reversal',     -- an approved reward rejected later (-)
  'booking_spend',       -- used on a booking token (-)
  'booking_release',     -- the token order failed or was left open: money back (+)
  'booking_return',      -- booking cancelled or rejected, or the token refunded (+)
  'withdrawal',          -- asked to be paid out (-)
  'withdrawal_reversal', -- withdrawal rejected or cancelled (+)
  'admin_credit',        -- (+) by an admin, with a reason
  'admin_debit',         -- (-) by an admin, with a reason
  'account_closed'       -- balance forfeited when the account is deleted (-)
);
create type public.wallet_withdrawal_status as enum ('requested', 'paid', 'rejected', 'cancelled');
create type public.wallet_hold_state as enum ('none', 'held', 'released', 'spent', 'returned');

create table public.wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Can only go below 0 through a reward reversal or a late payment (see wallet_post).
  balance numeric(12, 2) not null default 0,
  is_frozen boolean not null default false,
  frozen_reason text check (frozen_reason is null or char_length(frozen_reason) <= 300),
  frozen_at timestamptz,
  frozen_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index wallets_balance_idx on public.wallets (balance desc) where balance <> 0;
create index wallets_frozen_by_idx on public.wallets (frozen_by) where frozen_by is not null;
create trigger wallets_set_updated_at before update on public.wallets
  for each row execute function public.set_updated_at();

create table public.wallet_withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  amount numeric(10, 2) not null check (amount > 0),
  status public.wallet_withdrawal_status not null default 'requested',
  method public.payout_method not null,
  -- Masked, copied at request time: "UPI name@bank" or "Bank account ending 1234 (IFSC)".
  destination text not null check (char_length(destination) between 3 and 250),
  reference text check (reference is null or char_length(reference) between 3 and 60),
  review_note text check (review_note is null or char_length(review_note) <= 300),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  constraint wallet_withdrawals_paid_has_reference check ((status = 'paid') = (reference is not null))
);
-- One open request per person: they wait for it to be paid before asking again.
create unique index wallet_withdrawals_one_open_key on public.wallet_withdrawals (user_id)
  where status = 'requested';
create index wallet_withdrawals_user_idx on public.wallet_withdrawals (user_id, requested_at desc);
create index wallet_withdrawals_status_idx on public.wallet_withdrawals (status, requested_at);
create index wallet_withdrawals_reviewed_by_idx on public.wallet_withdrawals (reviewed_by)
  where reviewed_by is not null;

create table public.wallet_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.wallets (user_id) on delete cascade,
  kind public.wallet_entry_kind not null,
  amount numeric(10, 2) not null check (amount <> 0),
  balance_after numeric(12, 2) not null,
  reward_id uuid references public.referral_rewards (id) on delete restrict,
  payment_id uuid references public.payments (id) on delete restrict,
  withdrawal_id uuid references public.wallet_withdrawals (id) on delete restrict,
  note text check (note is null or char_length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint wallet_entries_sign check (
    (kind in ('reward', 'booking_release', 'booking_return', 'withdrawal_reversal', 'admin_credit') and amount > 0)
    or (kind in ('reward_reversal', 'booking_spend', 'withdrawal', 'admin_debit', 'account_closed') and amount < 0)
  ),
  constraint wallet_entries_links check (
    (kind in ('reward', 'reward_reversal')) = (reward_id is not null)
    and (kind in ('booking_spend', 'booking_release', 'booking_return')) = (payment_id is not null)
    and (kind in ('withdrawal', 'withdrawal_reversal')) = (withdrawal_id is not null)
  )
);
create index wallet_entries_user_idx on public.wallet_entries (user_id, id desc);
create index wallet_entries_payment_idx on public.wallet_entries (payment_id) where payment_id is not null;
create index wallet_entries_withdrawal_idx on public.wallet_entries (withdrawal_id) where withdrawal_id is not null;
create index wallet_entries_created_by_idx on public.wallet_entries (created_by) where created_by is not null;
-- A reward is credited once and reversed at most once.
create unique index wallet_entries_reward_key on public.wallet_entries (reward_id, kind)
  where reward_id is not null;

-- The ledger is history: nobody edits or removes a line, not even the service role.
create or replace function private.wallet_entries_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'wallet entries cannot be changed or deleted' using errcode = '42501';
end;
$$;
revoke all on function private.wallet_entries_append_only() from public;
create trigger wallet_entries_append_only before update or delete on public.wallet_entries
  for each row execute function private.wallet_entries_append_only();

alter table public.wallets enable row level security;
alter table public.wallet_entries enable row level security;
alter table public.wallet_withdrawals enable row level security;
-- Read only, for everyone: money moves only through the SECURITY DEFINER functions below.
grant select on public.wallets, public.wallet_entries, public.wallet_withdrawals to authenticated, service_role;

create policy "wallets: read own or admin" on public.wallets
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "wallet_entries: read own or admin" on public.wallet_entries
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "wallet_withdrawals: read own or admin" on public.wallet_withdrawals
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 3. The one place a balance changes
-- ---------------------------------------------------------------------------
-- Locks the person's wallet (creating it on first use), refuses to go below zero unless
-- p_allow_negative, writes the ledger line and returns the new balance.
create or replace function private.wallet_post(
  p_user_id uuid,
  p_kind public.wallet_entry_kind,
  p_amount numeric,
  p_note text default null,
  p_reward_id uuid default null,
  p_payment_id uuid default null,
  p_withdrawal_id uuid default null,
  p_actor uuid default null,
  p_allow_negative boolean default false
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_balance numeric(12, 2);
  next_balance numeric(12, 2);
begin
  if p_amount is null or p_amount = 0 or p_amount <> round(p_amount, 2) then
    raise exception 'wallet amount must be a non-zero amount in rupees and paise' using errcode = '22023';
  end if;
  insert into public.wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select balance into current_balance from public.wallets where user_id = p_user_id for update;
  next_balance := current_balance + p_amount;
  if p_amount < 0 and next_balance < 0 and not p_allow_negative then
    raise exception 'not enough money in the wallet (balance Rs %)', current_balance using errcode = '23514';
  end if;
  update public.wallets set balance = next_balance where user_id = p_user_id;
  insert into public.wallet_entries (user_id, kind, amount, balance_after, reward_id, payment_id, withdrawal_id, note, created_by)
  values (p_user_id, p_kind, p_amount, next_balance, p_reward_id, p_payment_id, p_withdrawal_id,
          nullif(left(trim(coalesce(p_note, '')), 300), ''), p_actor);
  return next_balance;
end;
$$;
revoke all on function private.wallet_post(uuid, public.wallet_entry_kind, numeric, text, uuid, uuid, uuid, uuid, boolean) from public;

-- ---------------------------------------------------------------------------
-- 4. Booking tokens paid partly from the wallet
-- ---------------------------------------------------------------------------
-- payments.amount stays what the gateway charges (the UPI part); wallet_amount is the rest.
-- The token is amount + wallet_amount, and that is what the owner is owed.
alter table public.payments
  add column wallet_amount numeric(10, 2) not null default 0 check (wallet_amount >= 0),
  add column wallet_state public.wallet_hold_state not null default 'none',
  add constraint payments_wallet_state_matches check ((wallet_amount = 0) = (wallet_state = 'none'));
create index payments_wallet_held_idx on public.payments (created_at) where wallet_state = 'held';

comment on column public.payments.wallet_amount is
  'Part of the token paid from the payer''s wallet. amount is the gateway (UPI) part only.';
comment on column public.payments.wallet_state is
  'held: taken from the wallet while the order is open. released: given back (order failed or left open). spent: the token is paid. returned: given back after a cancel, reject or refund.';

-- Before a payment row with a wallet part is written: check every rule.
create or replace function private.payments_wallet_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.platform_settings%rowtype;
  payer public.profiles%rowtype;
  w public.wallets%rowtype;
begin
  if new.wallet_amount = 0 then
    new.wallet_state := 'none';
    return new;
  end if;
  select * into s from public.platform_settings where id = 1;
  select * into payer from public.profiles where id = new.payer_id;
  select * into w from public.wallets where user_id = new.payer_id;
  if new.purpose <> 'booking_token' then
    raise exception 'wallet money can only be used on a booking token' using errcode = '42501';
  end if;
  if new.status <> 'created' then
    raise exception 'wallet money is taken when a payment opens' using errcode = '23514';
  end if;
  if not s.wallet_enabled then
    raise exception 'wallet payments are turned off right now' using errcode = '42501';
  end if;
  if payer.role <> 'tenant' or payer.deleted_at is not null or not payer.is_active then
    raise exception 'only room seekers can use wallet money on a booking' using errcode = '42501';
  end if;
  if w.is_frozen then
    raise exception 'this wallet is on hold. Please contact support' using errcode = '42501';
  end if;
  if new.wallet_amount > s.wallet_seeker_spend_cap then
    raise exception 'you can use at most Rs % from your wallet on one booking', s.wallet_seeker_spend_cap
      using errcode = '23514';
  end if;
  if new.amount + new.wallet_amount <> s.booking_token_amount then
    raise exception 'the UPI part and the wallet part must add up to the booking token' using errcode = '23514';
  end if;
  new.wallet_state := 'held';
  return new;
end;
$$;
revoke all on function private.payments_wallet_check() from public;
create trigger payments_wallet_check before insert on public.payments
  for each row execute function private.payments_wallet_check();

-- After the row exists (so the ledger can point at it): take the money.
create or replace function private.payments_wallet_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.wallet_post(new.payer_id, 'booking_spend', -new.wallet_amount,
    'Booking token', p_payment_id => new.id);
  return new;
end;
$$;
revoke all on function private.payments_wallet_hold() from public;
create trigger payments_wallet_hold after insert on public.payments
  for each row when (new.wallet_amount > 0)
  execute function private.payments_wallet_hold();

-- Status changes move the wallet part. Runs BEFORE the update, so a failed update (for
-- example a second paid token, refused by payments_one_paid_token_idx) undoes the ledger line.
create or replace function private.payments_wallet_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking_status public.booking_status;
begin
  if new.wallet_amount is distinct from old.wallet_amount then
    raise exception 'the wallet part of a payment cannot be changed' using errcode = '42501';
  end if;
  if old.wallet_amount = 0 then
    new.wallet_state := 'none';
    return new;
  end if;

  if new.status is not distinct from old.status then
    -- Only this migration's own functions (release_stale_wallet_holds, bookings_wallet_return)
    -- change the state without a status change; they set this flag first.
    if new.wallet_state is distinct from old.wallet_state
       and coalesce(current_setting('sasta.wallet_internal', true), '') <> 'on' then
      raise exception 'the wallet state of a payment cannot be changed' using errcode = '42501';
    end if;
    return new;
  end if;

  new.wallet_state := old.wallet_state;
  if new.status = 'failed' and old.wallet_state = 'held' then
    perform private.wallet_post(new.payer_id, 'booking_release', old.wallet_amount,
      'Payment did not go through', p_payment_id => new.id);
    new.wallet_state := 'released';
  elsif new.status = 'paid' then
    if old.wallet_state = 'released' then
      -- Paid after its wallet part was given back (a late payment of an old order): take it
      -- again. It may leave the balance below zero; later rewards fill it up.
      perform private.wallet_post(new.payer_id, 'booking_spend', -old.wallet_amount,
        'Booking token (paid late)', p_payment_id => new.id, p_allow_negative => true);
    end if;
    new.wallet_state := 'spent';
    select b.status into booking_status from public.bookings b where b.id = new.booking_id;
    if booking_status in ('cancelled', 'rejected') then
      perform private.wallet_post(new.payer_id, 'booking_return', old.wallet_amount,
        'Booking was cancelled', p_payment_id => new.id);
      new.wallet_state := 'returned';
    end if;
  elsif new.status = 'refunded' and old.wallet_state = 'spent' then
    perform private.wallet_post(new.payer_id, 'booking_return', old.wallet_amount,
      'Booking token refunded', p_payment_id => new.id);
    new.wallet_state := 'returned';
  end if;
  return new;
end;
$$;
revoke all on function private.payments_wallet_sync() from public;
create trigger payments_wallet_sync before update on public.payments
  for each row execute function private.payments_wallet_sync();

-- A cancelled or rejected booking gives back the wallet part of its token, paid or still open.
create or replace function private.bookings_wallet_return()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
begin
  perform set_config('sasta.wallet_internal', 'on', true);
  for p in
    select id, payer_id, wallet_amount, wallet_state from public.payments
     where booking_id = new.id and wallet_state in ('held', 'spent')
     for update
  loop
    perform private.wallet_post(p.payer_id,
      case when p.wallet_state = 'held' then 'booking_release' else 'booking_return' end::public.wallet_entry_kind,
      p.wallet_amount, 'Booking was ' || new.status::text, p_payment_id => p.id);
    update public.payments
       set wallet_state = case when p.wallet_state = 'held' then 'released' else 'returned' end::public.wallet_hold_state
     where id = p.id;
  end loop;
  perform set_config('sasta.wallet_internal', '', true);
  return new;
end;
$$;
revoke all on function private.bookings_wallet_return() from public;
create trigger bookings_wallet_return after update of status on public.bookings
  for each row when (new.status in ('cancelled', 'rejected') and old.status is distinct from new.status)
  execute function private.bookings_wallet_return();

-- Hourly cron (worker.ts): an order left open for an hour gives its wallet part back, so a
-- closed tab does not lock the money. If that order is still paid later, the sync trigger
-- takes the money again.
create or replace function public.release_stale_wallet_holds()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
  n integer := 0;
begin
  perform set_config('sasta.wallet_internal', 'on', true);
  for p in
    select id, payer_id, wallet_amount from public.payments
     where wallet_state = 'held' and status = 'created' and created_at < now() - interval '1 hour'
     order by created_at
     limit 500
     for update skip locked
  loop
    perform private.wallet_post(p.payer_id, 'booking_release', p.wallet_amount,
      'Payment was not completed', p_payment_id => p.id);
    update public.payments set wallet_state = 'released' where id = p.id;
    n := n + 1;
  end loop;
  perform set_config('sasta.wallet_internal', '', true);
  return n;
end;
$$;
revoke all on function public.release_stale_wallet_holds() from public, anon, authenticated;
grant execute on function public.release_stale_wallet_holds() to service_role;

-- ---------------------------------------------------------------------------
-- 5. Referral rewards now go into the wallet
-- ---------------------------------------------------------------------------
create or replace function public.review_referral_reward(p_reward_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.referral_rewards%rowtype;
  ref_role public.user_role;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  select * into r from public.referral_rewards where id = p_reward_id for update;
  if not found then
    raise exception 'reward not found' using errcode = 'P0002';
  end if;
  if r.status = 'paid' then
    raise exception 'this reward is already paid' using errcode = '23514';
  end if;
  if p_approve and r.status <> 'pending' then
    raise exception 'only a pending reward can be approved' using errcode = '23514';
  end if;
  if not p_approve and r.status = 'rejected' then
    return;
  end if;
  if not p_approve and nullif(trim(coalesce(p_note, '')), '') is null then
    raise exception 'give a reason for rejecting' using errcode = '23514';
  end if;

  update public.referral_rewards
     set status = case when p_approve then 'approved'::public.referral_reward_status else 'rejected' end,
         review_note = nullif(left(trim(coalesce(p_note, '')), 300), ''),
         reviewed_at = now(),
         reviewed_by = auth.uid()
   where id = p_reward_id;

  if p_approve then
    perform private.wallet_post(r.referrer_id, 'reward', r.amount, 'Referral: ' || r.owner_label,
      p_reward_id => r.id, p_actor => auth.uid());
  elsif r.status = 'approved' then
    -- It was already in the wallet: take it back, even if some of it was spent.
    perform private.wallet_post(r.referrer_id, 'reward_reversal', -r.amount,
      left('Reward reversed: ' || trim(p_note), 300), p_reward_id => r.id, p_actor => auth.uid(),
      p_allow_negative => true);
  end if;

  select role into ref_role from public.profiles where id = r.referrer_id;
  perform public.write_audit(case when p_approve then 'referral.approve' else 'referral.reject' end,
    'referral_reward', p_reward_id::text, jsonb_build_object('note', p_note, 'amount', r.amount));
  perform public.notify_user(r.referrer_id, 'system',
    case when p_approve then 'Referral reward added to your wallet' else 'Referral reward not approved' end,
    case when p_approve then
      case ref_role
        when 'tenant' then format('Rs %s is in your wallet. Use it on your next booking token.', r.amount)
        else format('Rs %s is in your wallet. You can withdraw it from your wallet page.', r.amount)
      end
    else coalesce(nullif(trim(p_note), ''), 'Contact support if you have questions.')
    end,
    case ref_role when 'partner' then '/partner/payouts' when 'owner' then '/owner/wallet' else '/dashboard/wallet' end);
end;
$$;

-- The bank payout of approved rewards is replaced by wallet withdrawals. Kept (same signature)
-- so the code that is live until this ships fails with a clear message.
create or replace function public.record_referral_payout(p_recipient_id uuid, p_reference text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  raise exception 'approved rewards now go into wallets. Pay withdrawals from Admin > Wallets'
    using errcode = '23514';
end;
$$;

-- Nothing is waiting for a bank payout any more: approved rewards are in wallets.
create or replace function public.admin_referral_balances(p_limit integer default 50, p_offset integer default 0)
returns table (
  recipient_id uuid, first_name text, last_name text, role public.user_role, phone text,
  approved_amount numeric, approved_count bigint, has_payout_details boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return;
end;
$$;

-- Approved rewards that were waiting for a payout move into wallets now (decision 6).
do $$
declare r record;
begin
  for r in
    select id, referrer_id, amount, owner_label from public.referral_rewards
     where status = 'approved' and payout_id is null
     order by created_at
  loop
    perform private.wallet_post(r.referrer_id, 'reward', r.amount, 'Referral: ' || r.owner_label,
      p_reward_id => r.id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Withdrawals (owners and partners)
-- ---------------------------------------------------------------------------
create or replace function public.request_wallet_withdrawal(p_amount numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  person public.profiles%rowtype;
  s public.platform_settings%rowtype;
  w public.wallets%rowtype;
  acct public.owner_payout_accounts%rowtype;
  wid uuid;
begin
  select * into person from public.profiles where id = me;
  if not found or person.deleted_at is not null or not person.is_active then
    raise exception 'please sign in again' using errcode = '42501';
  end if;
  if person.role not in ('owner', 'partner') then
    raise exception 'room seekers use their wallet on a booking token; it cannot be withdrawn' using errcode = '42501';
  end if;
  if person.role = 'partner' and not exists (
    select 1 from public.partner_profiles pp where pp.user_id = me and pp.status = 'approved'
  ) then
    raise exception 'your partner account needs to be approved first' using errcode = '42501';
  end if;
  select * into s from public.platform_settings where id = 1;
  if not s.wallet_enabled then
    raise exception 'withdrawals are paused right now. Please try again later' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'enter an amount in rupees' using errcode = '23514';
  end if;
  if person.role = 'owner' and (p_amount < s.wallet_owner_min_withdraw or p_amount > s.wallet_owner_withdraw_cap) then
    raise exception 'owners can withdraw between Rs % and Rs % at a time', s.wallet_owner_min_withdraw, s.wallet_owner_withdraw_cap
      using errcode = '23514';
  end if;
  if person.role = 'partner' and p_amount < s.referral_min_payout then
    raise exception 'the smallest withdrawal is Rs %', s.referral_min_payout using errcode = '23514';
  end if;
  select * into acct from public.owner_payout_accounts where owner_id = me;
  if not found then
    raise exception 'add your UPI ID or bank account first' using errcode = '23514';
  end if;

  -- Lock first, then check: two requests at once wait for each other here.
  insert into public.wallets (user_id) values (me) on conflict (user_id) do nothing;
  select * into w from public.wallets where user_id = me for update;
  if w.is_frozen then
    raise exception 'this wallet is on hold. Please contact support' using errcode = '42501';
  end if;
  if exists (select 1 from public.wallet_withdrawals where user_id = me and status = 'requested') then
    raise exception 'you already have a withdrawal waiting to be paid' using errcode = '23514';
  end if;

  insert into public.wallet_withdrawals (user_id, amount, method, destination)
  values (me, p_amount, acct.method,
    case acct.method
      when 'upi' then 'UPI ' || acct.upi_vpa
      else 'Bank account ending ' || acct.bank_account_last4 || ' (' || acct.bank_ifsc || ')'
    end)
  returning id into wid;
  perform private.wallet_post(me, 'withdrawal', -p_amount, 'Withdrawal requested',
    p_withdrawal_id => wid, p_actor => me);
  perform public.write_audit('wallet.withdraw_request', 'wallet_withdrawal', wid::text,
    jsonb_build_object('amount', p_amount));
  return wid;
end;
$$;

create or replace function public.cancel_wallet_withdrawal(p_withdrawal_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  wd public.wallet_withdrawals%rowtype;
begin
  select * into wd from public.wallet_withdrawals where id = p_withdrawal_id for update;
  if not found or wd.user_id is distinct from auth.uid() then
    raise exception 'withdrawal not found' using errcode = 'P0002';
  end if;
  if wd.status <> 'requested' then
    raise exception 'this withdrawal is already %', wd.status using errcode = '23514';
  end if;
  update public.wallet_withdrawals set status = 'cancelled', reviewed_at = now() where id = wd.id;
  perform private.wallet_post(wd.user_id, 'withdrawal_reversal', wd.amount, 'Withdrawal cancelled',
    p_withdrawal_id => wd.id, p_actor => wd.user_id);
end;
$$;

-- The admin pays by hand first, then records the UTR here; or rejects with a reason.
create or replace function public.review_wallet_withdrawal(
  p_withdrawal_id uuid, p_paid boolean, p_reference text default null, p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  wd public.wallet_withdrawals%rowtype;
  ref text := trim(coalesce(p_reference, ''));
  note text := nullif(left(trim(coalesce(p_note, '')), 300), '');
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  select * into wd from public.wallet_withdrawals where id = p_withdrawal_id for update;
  if not found then
    raise exception 'withdrawal not found' using errcode = 'P0002';
  end if;
  if wd.status <> 'requested' then
    raise exception 'this withdrawal is already %', wd.status using errcode = '23514';
  end if;
  if p_paid then
    if char_length(ref) not between 3 and 60 then
      raise exception 'enter the payment reference (UTR), 3 to 60 characters' using errcode = '23514';
    end if;
    update public.wallet_withdrawals
       set status = 'paid', reference = ref, review_note = note, reviewed_at = now(), reviewed_by = auth.uid()
     where id = wd.id;
    perform public.notify_user(wd.user_id, 'system', 'Wallet withdrawal sent',
      format('We sent Rs %s to your %s. Payment reference %s.', wd.amount, wd.destination, ref), null);
  else
    if note is null then
      raise exception 'give a reason for rejecting' using errcode = '23514';
    end if;
    update public.wallet_withdrawals
       set status = 'rejected', review_note = note, reviewed_at = now(), reviewed_by = auth.uid()
     where id = wd.id;
    perform private.wallet_post(wd.user_id, 'withdrawal_reversal', wd.amount, 'Withdrawal not approved: ' || note,
      p_withdrawal_id => wd.id, p_actor => auth.uid());
    perform public.notify_user(wd.user_id, 'system', 'Wallet withdrawal not approved',
      format('Rs %s is back in your wallet. %s', wd.amount, note), null);
  end if;
  perform public.write_audit(case when p_paid then 'wallet.withdraw_paid' else 'wallet.withdraw_reject' end,
    'wallet_withdrawal', wd.id::text, jsonb_build_object('amount', wd.amount, 'reference', nullif(ref, ''), 'note', note));
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Admin controls
-- ---------------------------------------------------------------------------
create or replace function public.admin_wallet_adjust(p_user_id uuid, p_amount numeric, p_reason text)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
  balance numeric;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if reason is null or char_length(reason) < 3 then
    raise exception 'give a reason (it is shown to the person)' using errcode = '23514';
  end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 or p_amount <> round(p_amount, 2) then
    raise exception 'enter an amount between Rs -100000 and Rs 100000, not 0' using errcode = '23514';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and deleted_at is null and role <> 'admin') then
    raise exception 'person not found' using errcode = 'P0002';
  end if;
  balance := private.wallet_post(p_user_id,
    case when p_amount > 0 then 'admin_credit' else 'admin_debit' end::public.wallet_entry_kind,
    p_amount, reason, p_actor => auth.uid());
  perform public.write_audit('wallet.adjust', 'wallet', p_user_id::text,
    jsonb_build_object('amount', p_amount, 'reason', reason, 'balance', balance));
  perform public.notify_user(p_user_id, 'system',
    case when p_amount > 0 then 'Money added to your wallet' else 'Money taken from your wallet' end,
    format('Rs %s. %s', abs(p_amount), reason), null);
  return balance;
end;
$$;

create or replace function public.admin_set_wallet_frozen(p_user_id uuid, p_frozen boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if p_frozen and reason is null then
    raise exception 'give a reason for putting the wallet on hold' using errcode = '23514';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and role <> 'admin') then
    raise exception 'person not found' using errcode = 'P0002';
  end if;
  insert into public.wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.wallets
     set is_frozen = p_frozen,
         frozen_reason = case when p_frozen then reason else null end,
         frozen_at = case when p_frozen then now() else null end,
         frozen_by = case when p_frozen then auth.uid() else null end
   where user_id = p_user_id;
  perform public.write_audit(case when p_frozen then 'wallet.freeze' else 'wallet.unfreeze' end,
    'wallet', p_user_id::text, jsonb_build_object('reason', reason));
end;
$$;

-- Totals for Admin > Wallets, summed in Postgres (issue #44).
create or replace function public.admin_wallet_totals()
returns table (
  total_balance numeric, wallets_with_balance bigint, frozen_wallets bigint,
  open_withdrawals bigint, open_withdrawal_amount numeric,
  paid_withdrawal_amount numeric, spent_on_bookings numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query select
    (select coalesce(sum(balance), 0)::numeric from public.wallets),
    (select count(*) from public.wallets where balance <> 0),
    (select count(*) from public.wallets where is_frozen),
    (select count(*) from public.wallet_withdrawals where status = 'requested'),
    (select coalesce(sum(amount), 0)::numeric from public.wallet_withdrawals where status = 'requested'),
    (select coalesce(sum(amount), 0)::numeric from public.wallet_withdrawals where status = 'paid'),
    (select coalesce(sum(wallet_amount), 0)::numeric from public.payments where wallet_state = 'spent');
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Account deletion: pending rewards are dropped, the rest of the balance is forfeited.
-- A withdrawal already asked for stays, so the admin can still pay it (the destination was
-- copied when it was asked for).
-- ---------------------------------------------------------------------------
create or replace function private.profiles_referrals_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  left_over numeric;
begin
  delete from public.referral_leads where partner_id = new.id;
  delete from public.partner_profiles where user_id = new.id;
  update public.referral_rewards
     set status = 'rejected', review_note = 'Account closed before review'
   where referrer_id = new.id and status = 'pending';
  select balance into left_over from public.wallets where user_id = new.id for update;
  if left_over > 0 then
    perform private.wallet_post(new.id, 'account_closed', -left_over, 'Account deleted');
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.request_wallet_withdrawal(numeric) from public, anon;
revoke all on function public.cancel_wallet_withdrawal(uuid) from public, anon;
revoke all on function public.review_wallet_withdrawal(uuid, boolean, text, text) from public, anon;
revoke all on function public.admin_wallet_adjust(uuid, numeric, text) from public, anon;
revoke all on function public.admin_set_wallet_frozen(uuid, boolean, text) from public, anon;
revoke all on function public.admin_wallet_totals() from public, anon;
grant execute on function public.request_wallet_withdrawal(numeric) to authenticated;
grant execute on function public.cancel_wallet_withdrawal(uuid) to authenticated;
grant execute on function public.review_wallet_withdrawal(uuid, boolean, text, text) to authenticated;
grant execute on function public.admin_wallet_adjust(uuid, numeric, text) to authenticated;
grant execute on function public.admin_set_wallet_frozen(uuid, boolean, text) to authenticated;
grant execute on function public.admin_wallet_totals() to authenticated;
