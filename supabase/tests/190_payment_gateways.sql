-- 0031: gateway choice, per-gateway ids, and owner payout details (owner/admin only, no ciphertext reads).
begin;

select tests.create_user('gw-t@test.local', '{"first_name":"Gw","last_name":"Tenant","phone":"9000000091"}') as id \gset t_
select tests.create_user('gw-o@test.local', '{"role":"owner","first_name":"Gw","last_name":"Owner","phone":"9000000092"}') as id \gset o_
select tests.create_user('gw-o2@test.local', '{"role":"owner","first_name":"Other","last_name":"Owner","phone":"9000000093"}') as id \gset o2_
select tests.create_user('gw-adm@test.local', '{"first_name":"Admin"}') as id \gset adm_
update public.profiles set role = 'admin' where id = :'adm_id';

-- gateway setting: defaults to Paysharp, Razorpay can never be chosen, only admins may change it
select tests.assert((select payment_gateway from public.platform_settings where id = 1) = 'paysharp', 'paysharp is the default gateway');
select tests.expect_error($q$update public.platform_settings set payment_gateway = 'razorpay' where id = 1$q$, '23514', 'razorpay cannot be chosen');
select tests.login(:'o_id');
update public.platform_settings set payment_gateway = 'zoho' where id = 1;
select tests.logout();
select tests.assert((select payment_gateway from public.platform_settings where id = 1) = 'paysharp', 'owner cannot change the gateway');
select tests.login(:'adm_id');
update public.platform_settings set payment_gateway = 'cashfree' where id = 1;
select tests.logout();
select tests.assert((select payment_gateway from public.platform_settings where id = 1) = 'cashfree', 'admin changes the gateway');

-- payment ids are unique per gateway, not across gateways
select id as id from public.cities where slug = 'hyderabad' \gset city_
insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Madhapur room for gateway test', 'single_room', 9000, 9000, '4 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000092', 'approved', now())
returning id \gset p_
select tests.login(:'t_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'p_id', :'t_id', current_date + 5, 3) returning id \gset b1_
select tests.logout();
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, gateway_payment_id, status)
values (:'b1_id', :'t_id', :'o_id', 'booking_token', 499, 'cashfree', 'sr_gw1', '5114910', 'failed');
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, gateway_payment_id, status)
values (:'b1_id', :'t_id', :'o_id', 'booking_token', 499, 'zoho', 'sr_gw2', '5114910', 'failed');
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, gateway_payment_id, status) values (%L, %L, %L, 'booking_token', 499, 'zoho', 'sr_gw3', '5114910', 'failed')$q$, :'b1_id', :'t_id', :'o_id'), '23505', 'same payment id twice on one gateway');
insert into public.payment_events (gateway, event_id, event_type, payload) values ('cashfree', 'evt_1', 'PAYMENT_SUCCESS_WEBHOOK', '{}');
insert into public.payment_events (gateway, event_id, event_type, payload) values ('zoho', 'evt_1', 'payment.succeeded', '{}');
select tests.expect_error($q$insert into public.payment_events (gateway, event_id, event_type, payload) values ('zoho', 'evt_1', 'payment.succeeded', '{}')$q$, '23505', 'duplicate event on one gateway');

-- payout details: end users cannot write them, even for themselves
select tests.login(:'o_id');
select tests.expect_error(format($q$insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (%L, 'upi', 'Gw Owner', 'gwowner@okaxis')$q$, :'o_id'), '42501', 'owner writes payout row directly');
select tests.logout();

-- the server writes them, only for owners, and the method decides which fields are allowed
insert into public.owner_payout_accounts (owner_id, method, account_holder_name, bank_account_ciphertext, bank_account_last4, bank_ifsc)
values (:'o_id', 'bank_account', 'Gw Owner', 'v1:aXYxMjM0NTY3ODkw:Y2lwaGVydGV4dA==', '6789', 'HDFC0001234');
-- 0034: referral rewards can go to any account, so only admin accounts are refused now.
select tests.expect_error(format($q$insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (%L, 'upi', 'Gw Admin', 'gwadmin@okaxis')$q$, :'adm_id'), '42501', 'payout row for an admin');
select tests.expect_error(format($q$insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa, bank_ifsc) values (%L, 'upi', 'Other Owner', 'other@okaxis', 'HDFC0001234')$q$, :'o2_id'), '23514', 'upi row with bank fields');
select tests.expect_error(format($q$insert into public.owner_payout_accounts (owner_id, method, account_holder_name, bank_account_ciphertext, bank_account_last4, bank_ifsc) values (%L, 'bank_account', 'Other Owner', 'plain 1234567890', '7890', 'HDFC0001234')$q$, :'o2_id'), '23514', 'unencrypted account number');
select tests.expect_error(format($q$insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (%L, 'upi', 'Other Owner', 'not-a-vpa')$q$, :'o2_id'), '23514', 'malformed UPI ID');
insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (:'o2_id', 'upi', 'Other Owner', 'other.owner@okaxis');

-- reads: the owner sees their own row without the ciphertext; others see nothing; admins see all
select tests.login(:'o_id');
select tests.assert((select bank_account_last4 from public.owner_payout_accounts where owner_id = :'o_id') = '6789', 'owner reads own masked details');
select tests.assert((select count(*) from public.owner_payout_accounts) = 1, 'owner sees only own row');
select tests.expect_error('select bank_account_ciphertext from public.owner_payout_accounts', '42501', 'owner reads ciphertext');
select tests.logout();
select tests.login(:'t_id');
select tests.assert((select count(*) from public.owner_payout_accounts) = 0, 'tenant sees no payout rows');
select tests.logout();
select tests.login(:'adm_id');
select tests.assert((select count(*) from public.owner_payout_accounts) = 2, 'admin sees all payout rows');
select tests.expect_error('select bank_account_ciphertext from public.owner_payout_accounts', '42501', 'admin reads ciphertext through the API');
select tests.logout();
select tests.anon();
select tests.expect_error('select owner_id from public.owner_payout_accounts', '42501', 'anon reads payout rows');
select tests.logout();

-- deleting the account removes its payout details
update public.profiles set deleted_at = now() where id = :'o2_id';
select tests.assert(not exists (select 1 from public.owner_payout_accounts where owner_id = :'o2_id'), 'deleted account loses payout details');

rollback;
