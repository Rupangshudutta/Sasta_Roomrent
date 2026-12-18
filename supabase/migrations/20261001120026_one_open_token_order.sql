-- 0026: at most one open (status = created) booking-token order per booking.
--
-- createBookingTokenOrderAction reuses the open order, but two requests that arrive together
-- (double click, two tabs) can both see "no open order" and each create one. Both orders could
-- then be paid, and payments_one_paid_token_idx leaves the second charge recorded nowhere. With
-- this index the second insert fails, so only one order is ever handed to Checkout.

-- Older duplicates (only possible before this migration): keep the newest open order per
-- booking and close the rest, so the index can be built.
update public.payments p
   set status = 'failed',
       failure_reason = coalesce(p.failure_reason, 'Superseded by a newer order')
 where p.status = 'created'
   and exists (
     select 1 from public.payments newer
      where newer.booking_id = p.booking_id
        and newer.purpose = p.purpose
        and newer.status = 'created'
        and newer.created_at > p.created_at
   );

create unique index if not exists payments_one_open_order_idx
  on public.payments (booking_id, purpose) where status = 'created';
