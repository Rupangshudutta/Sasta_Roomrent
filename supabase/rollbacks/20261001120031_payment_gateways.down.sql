-- Rollback for 0031 (payment gateways + owner payout details). Run by hand only, after a
-- backup, and only together with reverting the application code that uses the new columns.
--
-- What it keeps: every payment row and webhook event (columns are renamed back).
-- What it loses: the gateway / checkout columns, the admin's gateway choice, and ALL owner
-- payout details (the table is dropped). Export owner_payout_accounts first if needed.
-- It refuses to run when two payments share a payment id across gateways, because the old
-- global unique constraint could not be restored.
begin;

do $$
begin
  if exists (
    select gateway_payment_id from public.payments
     where gateway_payment_id is not null
     group by gateway_payment_id having count(*) > 1
  ) then
    raise exception 'payment ids repeat across gateways; resolve before rolling back 0031';
  end if;
end;
$$;

drop trigger if exists profiles_drop_payout_on_delete on public.profiles;
drop function if exists private.profiles_drop_payout_on_delete();
drop table if exists public.owner_payout_accounts;
drop function if exists private.owner_payout_accounts_check_owner();
drop type if exists public.payout_verification_status;
drop type if exists public.payout_method;

alter table public.platform_settings drop column payment_gateway;

alter table public.payment_events drop constraint payment_events_gateway_event_key;
alter table public.payment_events add constraint payment_events_event_id_key unique (event_id);
alter index public.payment_events_gateway_order_idx rename to payment_events_order_idx;
alter table public.payment_events rename column gateway_order_id to razorpay_order_id;
alter table public.payment_events rename column gateway_payment_id to razorpay_payment_id;
alter table public.payment_events drop column gateway;

alter table public.payments drop column checkout;
drop index public.payments_gateway_payment_id_key;
alter table public.payments rename constraint payments_gateway_order_id_key to payments_razorpay_order_id_key;
alter table public.payments rename column gateway_signature to razorpay_signature;
alter table public.payments rename column gateway_payment_id to razorpay_payment_id;
alter table public.payments rename column gateway_order_id to razorpay_order_id;
alter table public.payments add constraint payments_razorpay_payment_id_key unique (razorpay_payment_id);
alter table public.payments drop column gateway;

drop type public.payment_gateway;

-- payments_notify() keeps the gateway-neutral wording from 0031 but must read the old columns.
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
      format('Your booking token for "%s" was received. Reference %s.', coalesce(prop_title, 'the listing'), coalesce(new.razorpay_payment_id, new.razorpay_order_id)),
      '/dashboard/bookings/' || new.booking_id::text);
  elsif new.status = 'refunded' and old.status is distinct from 'refunded' then
    perform public.notify_user(new.payer_id, 'system', 'Refund processed',
      'Your booking token refund has been processed. It can take 5-7 working days to reach your account.',
      '/dashboard/payments');
  end if;
  return new;
end;
$$;

commit;
