-- 0039: admin payments switch and owner booking-token payouts (issue #61).
begin;

select tests.create_user('otp-t@test.local', '{"first_name":"Tara","last_name":"Seeker","phone":"9000000251"}') as id \gset t_
select tests.create_user('otp-o@test.local', '{"role":"owner","first_name":"Omi","last_name":"Owner","phone":"9000000252"}') as id \gset o_
select tests.create_user('otp-o2@test.local', '{"role":"owner","first_name":"Other","last_name":"Owner","phone":"9000000253"}') as id \gset o2_
select tests.create_user('otp-a@test.local', '{"first_name":"Asha"}') as id \gset a_
update public.profiles set role = 'admin' where id = :'a_id';
select id as id from public.cities where slug = 'pune' \gset city_

-- 1. The switch: off by default, only an admin can change it.
select tests.assert((select not payments_enabled from public.platform_settings where id = 1), 'payments start switched off');
select tests.login(:'o_id');
update public.platform_settings set payments_enabled = true where id = 1;
select tests.logout();
select tests.assert((select not payments_enabled from public.platform_settings where id = 1), 'owner cannot switch payments on');
select tests.login(:'a_id');
update public.platform_settings set payments_enabled = true where id = 1;
select tests.logout();
select tests.assert((select payments_enabled from public.platform_settings where id = 1), 'admin switches payments on');

-- Four bookings on four listings of the same owner, each with a paid token.
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
select :'o_id', 'Token payout room ' || n, 'single_room', 8000, n || ' Test Lane', 'Baner', :'city_id', 'Maharashtra', '411045', '9000000252', 'approved', now()
  from generate_series(1, 4) n;
select tests.login(:'t_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months)
select id, :'t_id', current_date + 5, 3 from public.properties where owner_id = :'o_id' and title like 'Token payout room %';
select tests.logout();
select id as id from public.bookings b where b.tenant_id = :'t_id' and b.property_id = (select id from public.properties where title = 'Token payout room 1') \gset b1_
select id as id from public.bookings b where b.tenant_id = :'t_id' and b.property_id = (select id from public.properties where title = 'Token payout room 2') \gset b2_
select id as id from public.bookings b where b.tenant_id = :'t_id' and b.property_id = (select id from public.properties where title = 'Token payout room 3') \gset b3_
select id as id from public.bookings b where b.tenant_id = :'t_id' and b.property_id = (select id from public.properties where title = 'Token payout room 4') \gset b4_
update public.bookings set status = 'accepted' where id in (:'b1_id', :'b2_id', :'b3_id', :'b4_id');

-- A token paid partly from the wallet (the wallet triggers are covered by 230; skip them here).
set local session_replication_role = replica;
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, wallet_state, gateway, gateway_order_id, gateway_payment_id, status, paid_at)
values (:'b1_id', :'t_id', :'o_id', 'booking_token', 399, 100, 'spent', 'paysharp', 'sr_otp1', 'utr_otp1', 'paid', now())
returning id \gset p1_
set local session_replication_role = origin;
-- Triggers were off for that insert, so record the rate it would have fixed (default 10%).
insert into public.booking_token_commissions (payment_id, rate, source) values (:'p1_id', 10, 'platform');
-- 2. Commission per owner. Only admins set it; the token keeps the rate in force when it was paid.
select tests.assert((select commission_rate from public.platform_settings where id = 1) = 10, 'platform default is 10%');
select tests.login(:'o_id');
select tests.expect_error(format($q$insert into public.owner_commission_rates (owner_id, rate) values (%L, 1)$q$, :'o_id'), '42501', 'owner sets own rate');
select tests.logout();
select tests.login(:'t_id');
select tests.expect_error(format($q$insert into public.owner_commission_rates (owner_id, rate) values (%L, 1)$q$, :'o_id'), '42501', 'tenant sets a rate');
select tests.assert((select count(*) from public.owner_commissions) = 0, 'tenant sees no owners on the commission list');
select tests.logout();
select tests.login(:'a_id');
select tests.expect_error(format($q$insert into public.owner_commission_rates (owner_id, rate) values (%L, 100)$q$, :'o_id'), '23514', 'rate of 100%% refused');
select tests.expect_error(format($q$insert into public.owner_commission_rates (owner_id, rate) values (%L, 5)$q$, :'t_id'), '22023', 'rate for a non-owner refused');
insert into public.owner_commission_rates (owner_id, rate, note) values (:'o_id', 5, 'Launch offer');
select tests.assert((select rate = 5 and custom_rate = 5 from public.owner_commissions where owner_id = :'o_id')
                and (select rate = 10 and custom_rate is null from public.owner_commissions where owner_id = :'o2_id'),
                    'admin list: custom rate, others on the default');
select tests.logout();
select tests.assert((select updated_by from public.owner_commission_rates where owner_id = :'o_id') = :'a_id', 'rate records who set it');
select tests.login(:'o_id');
select tests.assert((select rate from public.owner_commission_rates where owner_id = :'o_id') = 5, 'owner reads own rate');
select tests.logout();
select tests.login(:'o2_id');
select tests.assert((select count(*) from public.owner_commission_rates) = 0, 'another owner cannot read it');
select tests.logout();

insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, gateway_payment_id, status, paid_at)
values (:'b2_id', :'t_id', :'o_id', 'booking_token', 499, 'paysharp', 'sr_otp2', 'utr_otp2', 'paid', now())
returning id \gset p2_
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, gateway_payment_id, status, paid_at)
values (:'b3_id', :'t_id', :'o_id', 'booking_token', 499, 'paysharp', 'sr_otp3', 'utr_otp3', 'paid', now())
returning id \gset p3_
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, status)
values (:'b4_id', :'t_id', :'o_id', 'booking_token', 499, 'paysharp', 'sr_otp4', 'failed')
returning id \gset p4_

-- A later change of the owner's rate leaves tokens already paid alone.
update public.owner_commission_rates set rate = 8 where owner_id = :'o_id';
select tests.assert((select rate from public.booking_token_commissions where payment_id = :'p2_id') = 5, 'paid token keeps the rate it was paid at');
select tests.assert(not exists (select 1 from public.booking_token_commissions where payment_id = :'p4_id'), 'failed payment gets no rate');

update public.bookings set status = 'active' where id = :'b1_id';
update public.bookings set status = 'cancelled' where id = :'b3_id';

-- 3. Buckets and the split, as the owner sees them.
select tests.login(:'o_id');
select tests.assert((select bucket from public.owner_token_earnings where payment_id = :'p1_id') = 'due', 'moved in: due');
select tests.assert((select gross_amount = 499 and commission_rate = 10 and commission_amount = 49.90 and amount = 449.10
                       from public.owner_token_earnings where payment_id = :'p1_id'),
                    'commission on the whole token, wallet part included: 499 less 10%');
select tests.assert((select commission_rate = 5 and commission_amount = 24.95 and amount = 474.05
                       from public.owner_token_earnings where payment_id = :'p2_id'),
                    'owner rate 5%: 499 less 24.95');
select tests.assert((select bucket from public.owner_token_earnings where payment_id = :'p2_id') = 'on_hold', 'accepted: on hold');
select tests.assert((select bucket from public.owner_token_earnings where payment_id = :'p3_id') = 'review', 'cancelled after paying: needs a decision');
select tests.assert(not exists (select 1 from public.owner_token_earnings where payment_id = :'p4_id'), 'failed payment is not an earning');
select tests.assert((select n from public.owner_token_totals() where bucket = 'due') = 1
                and (select total = 474.05 and gross = 499 and commission = 24.95 from public.owner_token_totals() where bucket = 'on_hold'),
                    'owner totals per bucket');
-- Owners cannot record a payout to themselves.
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference) values (%L, 'UTR12345678')$q$, :'p1_id'), '42501', 'owner records own payout');
select tests.logout();

select tests.login(:'o2_id');
select tests.assert((select count(*) from public.owner_token_earnings) = 0, 'another owner sees none of these earnings');
select tests.logout();
select tests.login(:'t_id');
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference) values (%L, 'UTR12345678')$q$, :'p1_id'), '42501', 'tenant records a payout');
select tests.logout();
select tests.anon();
select tests.expect_error('select payment_id from public.owner_token_earnings', '42501', 'anon reads earnings');
select tests.expect_error('select * from public.owner_token_totals()', '42501', 'anon reads totals');
select tests.logout();

-- 4. Admin records payouts. Only a due token can be paid, once, and the row is filled by the database.
insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (:'o_id', 'upi', 'Omi Owner', 'omi.owner@okaxis');
select tests.login(:'a_id');
select tests.assert((select count(*) from public.owner_token_earnings where owner_id = :'o_id') = 3, 'admin sees every paid token');
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference) values (%L, 'UTR12345678')$q$, :'p2_id'), '22023', 'token not due until move-in');
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference) values (%L, 'UTR12345678')$q$, :'p3_id'), '22023', 'cancelled booking cannot be paid out');
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference) values (%L, 'UTR12345678')$q$, :'p4_id'), '22023', 'failed payment cannot be paid out');
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference) values (%L, 'ab')$q$, :'p1_id'), '23514', 'reference too short');
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference, owner_id, booking_id, amount) values (%L, 'UTR12345678', %L, %L, 9999)$q$, :'p1_id', :'a_id', :'b2_id'), '42501', 'caller cannot set owner, booking or amount');
insert into public.owner_token_payouts (payment_id, reference, note) values (:'p1_id', '  UTR12345678 ', 'Paid by UPI');
select tests.expect_error(format($q$insert into public.owner_token_payouts (payment_id, reference) values (%L, 'UTR99999999')$q$, :'p1_id'), '23505', 'same token paid out twice');
select tests.expect_error(format($q$update public.owner_token_payouts set amount = 1 where payment_id = %L$q$, :'p1_id'), '42501', 'payout record cannot be changed');
select tests.expect_error(format($q$delete from public.owner_token_payouts where payment_id = %L$q$, :'p1_id'), '42501', 'payout record cannot be deleted');
select tests.logout();

select tests.assert((select owner_id = :'o_id' and booking_id = :'b1_id' and gross_amount = 499 and commission_rate = 10
                       and commission_amount = 49.90 and amount = 449.10 and reference = 'UTR12345678'
                       and method = 'upi' and destination = 'omi.owner@okaxis' and sent_by = :'a_id'
                       from public.owner_token_payouts where payment_id = :'p1_id'),
                    'payout row filled from the payment and the owner''s payout details');
select tests.assert(exists (select 1 from public.notifications where user_id = :'o_id' and title = 'Booking token sent' and body = 'We sent you ₹449.10 for "Token payout room 1" (token ₹499.00 less 10% commission). Reference UTR12345678.'),
                    'owner is told the payout was sent');

select tests.login(:'o_id');
select tests.assert((select bucket = 'sent' and reference = 'UTR12345678' from public.owner_token_earnings where payment_id = :'p1_id'), 'owner sees it as sent');
select tests.logout();
-- A tenant reading their own payment never sees the owner's payout destination.
select tests.login(:'t_id');
select tests.assert((select destination is null and reference is null from public.owner_token_earnings where payment_id = :'p1_id'), 'tenant sees no payout destination');
select tests.logout();

rollback;
