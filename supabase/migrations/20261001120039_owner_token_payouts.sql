-- 0039: admin payments switch and owner booking-token payouts (issue #61).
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
--    The owner gets the whole token, wallet part included (wallet rules, issue #46).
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
-- 2. Owner token payouts
-- ---------------------------------------------------------------------------
create table public.owner_token_payouts (
  payment_id uuid primary key references public.payments (id) on delete restrict,
  booking_id uuid not null references public.bookings (id) on delete restrict,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  amount numeric(10, 2) not null check (amount > 0),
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
  new.amount := pay.amount + pay.wallet_amount;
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
    format('We sent you %s for "%s". Reference %s.',
      to_char(new.amount, 'FM₹999999990.00'), coalesce(prop_title, 'your listing'), new.reference),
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

-- Every paid token with its bucket. Runs as the caller, so RLS on payments decides the rows:
-- the payee (owner) sees their own, an admin sees all, a tenant sees none of other owners'.
create view public.owner_token_earnings
with (security_invoker = true) as
select
  p.id as payment_id,
  p.booking_id,
  p.payee_id as owner_id,
  b.property_id,
  pr.title as property_title,
  (p.amount + p.wallet_amount) as amount,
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
where p.purpose = 'booking_token'
  and (p.status = 'paid' or (p.status = 'refunded' and o.payment_id is not null));

grant select on public.owner_token_earnings to authenticated, service_role;

-- Count and sum per bucket in Postgres (never by loading rows: max_rows is 1000).
create or replace function public.owner_token_totals()
returns table (bucket text, n bigint, total numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.bucket, count(*), coalesce(sum(e.amount), 0)
    from public.owner_token_earnings e
   group by e.bucket;
$$;
revoke all on function public.owner_token_totals() from public, anon;
grant execute on function public.owner_token_totals() to authenticated, service_role;
