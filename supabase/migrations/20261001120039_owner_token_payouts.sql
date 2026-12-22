-- 0039: admin payments switch, owner commission and owner booking-token payouts (issue #61).
--
-- 1. platform_settings.payments_enabled replaces the PAYMENTS_ENABLED server variable, so an
--    admin turns online payments on and off in Admin > Payments. The app still refuses to turn
--    it on while the chosen gateway has no keys. Off by default, as the variable was.
-- 2. owner_token_payouts records that Sasta Room sent an owner their booking token. Before
--    this there was no record of what each owner was owed or had been paid.
--    A paid token belongs to one bucket (view owner_token_earnings):
--      on_hold  booking accepted, tenant not moved in yet
--      due      owner marked the tenant as moved in (booking active or completed)
--      review   booking cancelled or rejected after the token was paid: refund or pay
--      sent     an admin recorded the payout
-- 3. Commission: Sasta Room keeps a percentage of each token and sends the owner the rest.
--    The rate is platform_settings.commission_rate (default 10) unless an admin set one for that
--    owner in owner_commission_rates. The rate is frozen for each token when it is paid
--    (booking_token_commissions), so a later change never rewrites tokens already paid.
--    Commission is taken on the whole token, wallet part included: Sasta Room covers the wallet
--    part (wallet rules, issue #46).
--
-- No new SECURITY DEFINER function in public: admins insert through RLS, a private trigger
-- checks and fills the row, and the view and the totals run as the caller (RLS decides who
-- sees which rows: the owner their own, an admin all).

-- ---------------------------------------------------------------------------
-- 1. Admin switch
-- ---------------------------------------------------------------------------
alter table public.platform_settings
  add column payments_enabled boolean not null default false;

-- ---------------------------------------------------------------------------
-- 2. Commission per owner, frozen per token
-- ---------------------------------------------------------------------------
create table public.owner_commission_rates (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  rate numeric(5, 2) not null check (rate >= 0 and rate < 100),
  note text check (note is null or char_length(note) <= 300),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index owner_commission_rates_updated_by_idx on public.owner_commission_rates (updated_by);

-- Only an owner account can have its own rate; the editor is always the caller.
create or replace function private.owner_commission_rates_fill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles where id = new.owner_id and role = 'owner' and deleted_at is null
  ) then
    raise exception 'a commission rate can only be set for an owner account' using errcode = '22023';
  end if;
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.owner_commission_rates_fill() from public;
create trigger owner_commission_rates_fill before insert or update on public.owner_commission_rates
  for each row execute function private.owner_commission_rates_fill();

alter table public.owner_commission_rates enable row level security;
grant select on public.owner_commission_rates to authenticated;
-- update includes owner_id because an upsert writes every column it sends (RLS and the trigger still
-- limit it to admins and owner accounts).
grant insert (owner_id, rate, note), update (owner_id, rate, note), delete on public.owner_commission_rates to authenticated;
grant all on public.owner_commission_rates to service_role;
create policy "owner_commission_rates: owner or admin read" on public.owner_commission_rates
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));
create policy "owner_commission_rates: admin insert" on public.owner_commission_rates
  for insert to authenticated with check ((select private.is_admin()));
create policy "owner_commission_rates: admin update" on public.owner_commission_rates
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "owner_commission_rates: admin delete" on public.owner_commission_rates
  for delete to authenticated using ((select private.is_admin()));

-- The rate in force when the token was paid. Written only by the trigger below.
create table public.booking_token_commissions (
  payment_id uuid primary key references public.payments (id) on delete cascade,
  rate numeric(5, 2) not null check (rate >= 0 and rate <= 100),
  source text not null check (source in ('owner', 'platform')),
  fixed_at timestamptz not null default now()
);

create or replace function private.owner_commission_rate(p_owner uuid)
returns table (rate numeric, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(o.rate, s.commission_rate), case when o.rate is null then 'platform' else 'owner' end
    from public.platform_settings s
    left join public.owner_commission_rates o on o.owner_id = p_owner
   where s.id = 1;
$$;
revoke all on function private.owner_commission_rate(uuid) from public;

create or replace function private.payments_fix_commission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.purpose = 'booking_token' and new.status = 'paid'
     and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    insert into public.booking_token_commissions (payment_id, rate, source)
    select new.id, r.rate, r.source from private.owner_commission_rate(new.payee_id) r
    on conflict (payment_id) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.payments_fix_commission() from public;
create trigger payments_fix_commission after insert or update of status on public.payments
  for each row execute function private.payments_fix_commission();

-- Tokens already paid before this migration take today's rate.
insert into public.booking_token_commissions (payment_id, rate, source)
select p.id, r.rate, r.source
  from public.payments p
  cross join lateral private.owner_commission_rate(p.payee_id) r
 where p.purpose = 'booking_token' and p.status in ('paid', 'refunded')
on conflict (payment_id) do nothing;

alter table public.booking_token_commissions enable row level security;
grant select on public.booking_token_commissions to authenticated;
grant all on public.booking_token_commissions to service_role;
-- Readable with the payment: the owner it is paid to, or an admin.
create policy "booking_token_commissions: payee or admin read" on public.booking_token_commissions
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.payments p where p.id = payment_id and p.payee_id = (select auth.uid()))
  );

-- Every owner with the rate that applies to their next paid token (admin page).
create view public.owner_commissions
with (security_invoker = true) as
select
  pr.id as owner_id,
  pr.first_name,
  pr.last_name,
  pr.phone,
  pr.email,
  o.rate as custom_rate,
  coalesce(o.rate, s.commission_rate) as rate,
  o.note,
  o.updated_at,
  (select count(*) from public.properties p where p.owner_id = pr.id and p.status = 'approved') as live_listings,
  (select count(*) from public.properties p where p.owner_id = pr.id and p.status = 'pending') as pending_listings,
  lower(concat_ws(' ', pr.first_name, pr.last_name, pr.phone, pr.email)) as search
from public.profiles pr
cross join public.platform_settings s
left join public.owner_commission_rates o on o.owner_id = pr.id
where pr.role = 'owner' and pr.deleted_at is null and s.id = 1
  -- Contact details stay with admins (and the owner's own row), whatever profiles' RLS allows.
  and ((select private.is_admin()) or pr.id = (select auth.uid()));

grant select on public.owner_commissions to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Owner token payouts
-- ---------------------------------------------------------------------------
create table public.owner_token_payouts (
  payment_id uuid primary key references public.payments (id) on delete restrict,
  booking_id uuid not null references public.bookings (id) on delete restrict,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  -- The whole token (UPI + wallet part), the frozen rate, Sasta Room's part, and what was sent.
  gross_amount numeric(10, 2) not null check (gross_amount > 0),
  commission_rate numeric(5, 2) not null check (commission_rate >= 0 and commission_rate <= 100),
  commission_amount numeric(10, 2) not null check (commission_amount >= 0),
  amount numeric(10, 2) not null check (amount > 0),
  constraint owner_token_payouts_parts_add_up check (amount + commission_amount = gross_amount),
  -- Where it went, copied from the owner's payout details at the time (null if none).
  method public.payout_method,
  destination text check (destination is null or char_length(destination) <= 220),
  -- The UPI or bank reference (UTR) of the transfer.
  reference text not null check (char_length(btrim(reference)) between 4 and 64),
  note text check (note is null or char_length(note) <= 300),
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz not null default now()
);
create index owner_token_payouts_owner_idx on public.owner_token_payouts (owner_id, sent_at desc);
create index owner_token_payouts_booking_idx on public.owner_token_payouts (booking_id);
create index owner_token_payouts_sent_by_idx on public.owner_token_payouts (sent_by);

-- Every insert, whoever makes it: the token must be paid and due, and the row takes its owner,
-- booking, amount and destination from the database, never from the caller.
create or replace function private.owner_token_payouts_fill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.payments%rowtype;
  bk_status public.booking_status;
  acct record;
  prop_title text;
begin
  select * into pay from public.payments where id = new.payment_id for update;
  if not found then
    raise exception 'payment not found' using errcode = 'P0002';
  end if;
  if pay.purpose <> 'booking_token' or pay.status <> 'paid' then
    raise exception 'only a paid booking token can be paid out' using errcode = '22023';
  end if;
  select b.status, p.title into bk_status, prop_title
    from public.bookings b join public.properties p on p.id = b.property_id
   where b.id = pay.booking_id;
  if bk_status is null or bk_status not in ('active', 'completed') then
    raise exception 'this token is not due yet: the tenant has not moved in' using errcode = '22023';
  end if;

  new.booking_id := pay.booking_id;
  new.owner_id := pay.payee_id;
  new.gross_amount := pay.amount + pay.wallet_amount;
  select c.rate into new.commission_rate from public.booking_token_commissions c where c.payment_id = pay.id;
  if new.commission_rate is null then
    raise exception 'this token has no commission rate recorded' using errcode = '22023';
  end if;
  new.commission_amount := round(new.gross_amount * new.commission_rate / 100, 2);
  new.amount := new.gross_amount - new.commission_amount;
  if new.amount <= 0 then
    raise exception 'nothing to send: the commission is the whole token' using errcode = '22023';
  end if;
  new.reference := btrim(new.reference);
  new.sent_at := now();
  new.sent_by := coalesce((select auth.uid()), new.sent_by);

  select a.method, a.upi_vpa, a.bank_account_last4, a.bank_ifsc into acct
    from public.owner_payout_accounts a where a.owner_id = pay.payee_id;
  if found then
    new.method := acct.method;
    new.destination := case
      when acct.method = 'upi' then acct.upi_vpa
      else format('Bank account ending %s, IFSC %s', acct.bank_account_last4, acct.bank_ifsc)
    end;
  else
    new.method := null;
    new.destination := null;
  end if;

  perform public.notify_user(new.owner_id, 'system', 'Booking token sent',
    format('We sent you %s for "%s" (token %s less %s%% commission). Reference %s.',
      to_char(new.amount, 'FM₹999999990.00'), coalesce(prop_title, 'your listing'),
      to_char(new.gross_amount, 'FM₹999999990.00'), trim_scale(new.commission_rate)::text,
      new.reference),
    '/owner/payouts');
  return new;
end;
$$;
revoke all on function private.owner_token_payouts_fill() from public;

create trigger owner_token_payouts_fill before insert on public.owner_token_payouts
  for each row execute function private.owner_token_payouts_fill();

alter table public.owner_token_payouts enable row level security;

-- A payout record is permanent: no update or delete through the API.
grant select on public.owner_token_payouts to authenticated;
grant insert (payment_id, reference, note) on public.owner_token_payouts to authenticated;
grant all on public.owner_token_payouts to service_role;

create policy "owner_token_payouts: owner or admin read" on public.owner_token_payouts
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));
create policy "owner_token_payouts: admin insert" on public.owner_token_payouts
  for insert to authenticated
  with check ((select private.is_admin()));

-- Every paid token with its bucket and its split. Runs as the caller, so RLS on payments decides the rows:
-- the payee (owner) sees their own, an admin sees all, a tenant sees none of other owners'.
create view public.owner_token_earnings
with (security_invoker = true) as
select
  p.id as payment_id,
  p.booking_id,
  p.payee_id as owner_id,
  b.property_id,
  pr.title as property_title,
  (p.amount + p.wallet_amount) as gross_amount,
  coalesce(o.commission_rate, c.rate) as commission_rate,
  coalesce(o.commission_amount, round((p.amount + p.wallet_amount) * c.rate / 100, 2)) as commission_amount,
  coalesce(o.amount, (p.amount + p.wallet_amount) - round((p.amount + p.wallet_amount) * c.rate / 100, 2)) as amount,
  p.status as payment_status,
  p.paid_at,
  b.status as booking_status,
  case
    when o.payment_id is not null then 'sent'
    when b.status in ('active', 'completed') then 'due'
    when b.status = 'accepted' then 'on_hold'
    else 'review'
  end as bucket,
  o.reference,
  o.method,
  o.destination,
  o.note,
  o.sent_at
from public.payments p
join public.bookings b on b.id = p.booking_id
join public.properties pr on pr.id = b.property_id
left join public.owner_token_payouts o on o.payment_id = p.id
left join public.booking_token_commissions c on c.payment_id = p.id
where p.purpose = 'booking_token'
  and (p.status = 'paid' or (p.status = 'refunded' and o.payment_id is not null));

grant select on public.owner_token_earnings to authenticated, service_role;

-- Count and sum per bucket in Postgres (never by loading rows: max_rows is 1000).
create or replace function public.owner_token_totals()
returns table (bucket text, n bigint, total numeric, gross numeric, commission numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.bucket, count(*), coalesce(sum(e.amount), 0), coalesce(sum(e.gross_amount), 0),
         coalesce(sum(e.commission_amount), 0)
    from public.owner_token_earnings e
   group by e.bucket;
$$;
revoke all on function public.owner_token_totals() from public, anon;
grant execute on function public.owner_token_totals() to authenticated, service_role;
