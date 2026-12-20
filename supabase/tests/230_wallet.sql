-- 0036: wallets (issue #46). Rewards in, booking tokens and withdrawals out, admin controls.
-- Payment rows are written as the server does it (service role = this superuser session).
begin;

select id as id from public.cities where slug = 'hyderabad' \gset city_
select tests.create_user('wal-t@test.local', '{"first_name":"Tara","last_name":"Seeker","phone":"9000000301"}') as id \gset t_
select tests.create_user('wal-t2@test.local', '{"first_name":"Tanu","last_name":"Seeker","phone":"9000000302"}') as id \gset t2_
select tests.create_user('wal-o@test.local', '{"role":"owner","first_name":"Omkar","last_name":"Owner","phone":"9000000303"}') as id \gset o_
select tests.create_user('wal-p@test.local', '{"role":"partner","first_name":"Priya","last_name":"Partner","phone":"9000000304"}') as id \gset p_
select tests.create_user('wal-adm@test.local', '{"first_name":"Admin"}') as id \gset adm_
update public.profiles set role = 'admin' where id = :'adm_id';

-- 1. Settings: defaults, and the seeker cap always stays below the token.
select tests.assert((select wallet_enabled and wallet_seeker_spend_cap = 100 and wallet_owner_withdraw_cap = 100
  and wallet_owner_min_withdraw = 50 and booking_token_amount = 499 from public.platform_settings where id = 1), 'wallet defaults');
select tests.expect_error('update public.platform_settings set wallet_seeker_spend_cap = 499 where id = 1', '23514', 'cap equal to the token');
select tests.expect_error('update public.platform_settings set booking_token_amount = 80 where id = 1', '23514', 'token below the cap');
select tests.expect_error('update public.platform_settings set wallet_owner_min_withdraw = 200 where id = 1', '23514', 'owner minimum above the cap');
select tests.login(:'t_id');
update public.platform_settings set wallet_seeker_spend_cap = 400 where id = 1;
select tests.logout();
select tests.assert((select wallet_seeker_spend_cap = 100 from public.platform_settings where id = 1), 'user cannot change the cap');

-- 2. Rewards: 3 for the seeker, 1 for the owner, 12 for the partner (Rs 50 each).
create temporary table wal_owners on commit drop as
  select i, tests.create_user(format('wal-own%s@test.local', i),
           jsonb_build_object('role', 'owner', 'first_name', 'Own' || i, 'phone', '90000004' || lpad(i::text, 2, '0'))) as id
    from generate_series(1, 16) i;
grant select on wal_owners to authenticated;
insert into public.referral_rewards (referrer_id, referred_owner_id, owner_label, source, amount)
select case when i <= 3 then :'t_id'::uuid when i = 4 then :'o_id'::uuid else :'p_id'::uuid end, id, 'Own' || i, 'code', 50
  from wal_owners;
select tests.login(:'adm_id');
select public.review_partner(:'p_id', 'approved', null);
select public.review_referral_reward(r.id, true, null) from public.referral_rewards r join wal_owners w on w.id = r.referred_owner_id;
select tests.logout();
select tests.assert((select balance from public.wallets where user_id = :'t_id') = 150, 'seeker wallet 150');
select tests.assert((select balance from public.wallets where user_id = :'o_id') = 50, 'owner wallet 50');
select tests.assert((select balance from public.wallets where user_id = :'p_id') = 600, 'partner wallet 600');
select tests.assert((select count(*) from public.wallet_entries where kind = 'reward') = 16, 'one ledger line per approved reward');
select tests.assert(exists (select 1 from public.notifications where user_id = :'t_id' and title = 'Referral reward added to your wallet'
  and href = '/dashboard/wallet'), 'seeker told, with the wallet link');
-- Approving again cannot credit twice (the reward is no longer pending, and the ledger key holds).
select id as id from public.referral_rewards where referrer_id = :'t_id' limit 1 \gset rw_t_
select tests.login(:'adm_id');
select tests.expect_error(format('select public.review_referral_reward(%L, true, null)', :'rw_t_id'), '23514', 'approve twice');
select tests.logout();
select tests.expect_error(format($q$select private.wallet_post(%L, 'reward', 50, null, %L)$q$, :'t_id', :'rw_t_id'), '23505', 'same reward credited twice');

-- Nobody writes wallets, the ledger or withdrawals through the API, and each sees their own.
select tests.login(:'t_id');
select tests.expect_error(format($q$update public.wallets set balance = 100000 where user_id = %L$q$, :'t_id'), '42501', 'user sets own balance');
select tests.expect_error(format($q$insert into public.wallet_entries (user_id, kind, amount, balance_after, note) values (%L, 'admin_credit', 500, 650, 'x')$q$, :'t_id'), '42501', 'user writes a ledger line');
select tests.expect_error(format($q$insert into public.wallet_withdrawals (user_id, amount, method, destination) values (%L, 100, 'upi', 'UPI x@ok')$q$, :'t_id'), '42501', 'user writes a withdrawal');
select tests.expect_error(format($q$select private.wallet_post(%L, 'admin_credit', 500)$q$, :'t_id'), '42501', 'user calls the posting function');
select tests.assert((select count(*) from public.wallets) = 1 and (select count(*) from public.wallet_entries) = 3, 'seeker sees own wallet only');
select tests.logout();
select tests.expect_error('update public.wallet_entries set amount = 5000', '42501', 'ledger lines cannot be edited');
select tests.expect_error('delete from public.wallet_entries', '42501', 'ledger lines cannot be deleted');
select tests.assert(not has_function_privilege('authenticated', 'public.release_stale_wallet_holds()', 'execute')
  and not has_function_privilege('anon', 'public.release_stale_wallet_holds()', 'execute')
  and has_function_privilege('service_role', 'public.release_stale_wallet_holds()', 'execute'), 'stale release is server only');

-- 3. Booking token paid partly from the wallet.
insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Wallet booking room one', 'single_room', 9000, 9000, '4 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000303', 'approved', now()),
       (:'o_id', 'Wallet booking room two', 'single_room', 9000, 9000, '5 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000303', 'approved', now()),
       (:'o_id', 'Wallet booking room three', 'single_room', 9000, 9000, '6 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000303', 'approved', now()),
       (:'o_id', 'Wallet booking room four', 'single_room', 9000, 9000, '7 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000303', 'approved', now());
select id as id from public.properties where title = 'Wallet booking room one' \gset pr1_
select id as id from public.properties where title = 'Wallet booking room two' \gset pr2_
select id as id from public.properties where title = 'Wallet booking room three' \gset pr3_
select id as id from public.properties where title = 'Wallet booking room four' \gset pr4_
select tests.login(:'t_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'pr1_id', :'t_id', current_date + 5, 3) returning id \gset b1_
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'pr2_id', :'t_id', current_date + 6, 3) returning id \gset b2_
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'pr3_id', :'t_id', current_date + 7, 3) returning id \gset b3_
select tests.logout();
select tests.login(:'o_id');
update public.bookings set status = 'accepted' where id in (:'b1_id', :'b2_id', :'b3_id');
select tests.logout();

-- The rules
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 349, 150, 'paysharp', 'sr_w_cap')$q$, :'b1_id', :'t_id', :'o_id'), '23514', 'more than the cap');
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 499, 100, 'paysharp', 'sr_w_sum')$q$, :'b1_id', :'t_id', :'o_id'), '23514', 'parts must add up to the token');
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'rent', 399, 100, 'paysharp', 'sr_w_rent')$q$, :'b1_id', :'t_id', :'o_id'), '42501', 'only on a booking token');
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id, status) values (%L, %L, %L, 'booking_token', 399, 100, 'paysharp', 'sr_w_paid', 'paid')$q$, :'b1_id', :'t_id', :'o_id'), '23514', 'only when an order opens');
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 399, 100, 'paysharp', 'sr_w_owner')$q$, :'b1_id', :'o_id', :'o_id'), '42501', 'owners cannot spend at checkout');
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 399, 100, 'paysharp', 'sr_w_t2')$q$, :'b1_id', :'t2_id', :'o_id'), '23514', 'empty wallet cannot pay');
update public.platform_settings set wallet_enabled = false where id = 1;
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 399, 100, 'paysharp', 'sr_w_off')$q$, :'b1_id', :'t_id', :'o_id'), '42501', 'switched off');
update public.platform_settings set wallet_enabled = true where id = 1;
select tests.assert((select balance from public.wallets where user_id = :'t_id') = 150, 'refused attempts took nothing');

-- Order 1 opens (held), fails (released), opens again and is paid (spent).
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id)
values (:'b1_id', :'t_id', :'o_id', 'booking_token', 399, 100, 'paysharp', 'sr_w_1a') returning id \gset pay1a_
select tests.assert((select wallet_state = 'held' from public.payments where id = :'pay1a_id')
  and (select balance from public.wallets where user_id = :'t_id') = 50, 'held at order open');
select tests.expect_error(format($q$update public.payments set wallet_amount = 1 where id = %L$q$, :'pay1a_id'), '42501', 'wallet part is fixed');
select tests.expect_error(format($q$update public.payments set wallet_state = 'released' where id = %L$q$, :'pay1a_id'), '42501', 'wallet state follows status only');
update public.payments set status = 'failed', failure_reason = 'Superseded' where id = :'pay1a_id';
select tests.assert((select wallet_state = 'released' from public.payments where id = :'pay1a_id')
  and (select balance from public.wallets where user_id = :'t_id') = 150, 'released when the order fails');
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id)
values (:'b1_id', :'t_id', :'o_id', 'booking_token', 399, 100, 'paysharp', 'sr_w_1b') returning id \gset pay1b_
update public.payments set status = 'paid', gateway_payment_id = 'UTR1B', paid_at = now() where id = :'pay1b_id';
select tests.assert((select wallet_state = 'spent' from public.payments where id = :'pay1b_id')
  and (select balance from public.wallets where user_id = :'t_id') = 50, 'spent when paid');

-- The old order is paid late: refused as a second token, and the wallet is untouched.
select tests.expect_error(format($q$update public.payments set status = 'paid', gateway_payment_id = 'UTR1A' where id = %L$q$, :'pay1a_id'), '23505', 'second paid token refused');
select tests.assert((select wallet_state = 'released' from public.payments where id = :'pay1a_id')
  and (select balance from public.wallets where user_id = :'t_id') = 50, 'failed late payment changes no wallet money');

-- Refund gives the wallet part back once.
update public.payments set status = 'refunded', refunded_at = now() where id = :'pay1b_id';
select tests.assert((select wallet_state = 'returned' from public.payments where id = :'pay1b_id')
  and (select balance from public.wallets where user_id = :'t_id') = 150, 'returned on refund');

-- Booking 2: paid with the wallet, then cancelled by the seeker: wallet part back.
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id)
values (:'b2_id', :'t_id', :'o_id', 'booking_token', 399, 100, 'paysharp', 'sr_w_2') returning id \gset pay2_
update public.payments set status = 'paid', gateway_payment_id = 'UTR2', paid_at = now() where id = :'pay2_id';
select tests.login(:'t_id');
update public.bookings set status = 'cancelled', cancel_reason = 'Plans changed' where id = :'b2_id';
select tests.logout();
select tests.assert((select wallet_state = 'returned' from public.payments where id = :'pay2_id')
  and (select balance from public.wallets where user_id = :'t_id') = 150, 'returned on cancel');
-- A later refund of that token does not return it a second time.
update public.payments set status = 'refunded', refunded_at = now() where id = :'pay2_id';
select tests.assert((select balance from public.wallets where user_id = :'t_id') = 150, 'no double return');

-- Booking 3: an order left open for over an hour gives the money back (hourly cron) ...
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id, created_at)
values (:'b3_id', :'t_id', :'o_id', 'booking_token', 399, 100, 'paysharp', 'sr_w_3', now() - interval '2 hours') returning id \gset pay3_
select tests.assert(public.release_stale_wallet_holds() = 1, 'one stale hold released');
select tests.assert((select status = 'created' and wallet_state = 'released' from public.payments where id = :'pay3_id')
  and (select balance from public.wallets where user_id = :'t_id') = 150, 'stale hold back in the wallet, order still open');
select tests.assert(public.release_stale_wallet_holds() = 0, 'nothing released twice');
-- ... and if the seeker spends it elsewhere and the old order is still paid, it is taken again.
select tests.login(:'adm_id');
select public.admin_wallet_adjust(:'t_id', -100, 'Test debit to empty most of the wallet');
select tests.logout();
update public.payments set status = 'paid', gateway_payment_id = 'UTR3', paid_at = now() where id = :'pay3_id';
select tests.assert((select wallet_state = 'spent' from public.payments where id = :'pay3_id')
  and (select balance from public.wallets where user_id = :'t_id') = -50, 'late payment takes the money again, even below zero');
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 449, 50, 'paysharp', 'sr_w_neg')$q$, :'b1_id', :'t_id', :'o_id'), '23514', 'below zero cannot spend');
select tests.login(:'adm_id');
select public.admin_wallet_adjust(:'t_id', 200, 'Test credit back');
select tests.logout();
select tests.assert((select balance from public.wallets where user_id = :'t_id') = 150, 'admin credit');

-- A rejected booking with an open order releases the hold.
select tests.login(:'t2_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'pr4_id', :'t2_id', current_date + 9, 3) returning id \gset b4_
select tests.logout();
select tests.login(:'adm_id');
select public.admin_wallet_adjust(:'t2_id', 100, 'Goodwill credit for testing');
select tests.logout();
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id)
values (:'b4_id', :'t2_id', :'o_id', 'booking_token', 399, 100, 'paysharp', 'sr_w_4') returning id \gset pay4_
select tests.login(:'o_id');
update public.bookings set status = 'rejected' where id = :'b4_id';
select tests.logout();
select tests.assert((select wallet_state = 'released' from public.payments where id = :'pay4_id')
  and (select balance from public.wallets where user_id = :'t2_id') = 100, 'rejected booking releases the hold');

-- The ledger always adds up to the balance.
select tests.assert(not exists (
  select 1 from public.wallets w
   where w.balance <> (select coalesce(sum(amount), 0) from public.wallet_entries e where e.user_id = w.user_id)
), 'every balance equals the sum of its ledger');

-- 4. Withdrawals
select tests.login(:'t_id');
select tests.expect_error('select public.request_wallet_withdrawal(100)', '42501', 'seekers cannot withdraw');
select tests.logout();
select tests.login(:'o_id');
select tests.expect_error('select public.request_wallet_withdrawal(50)', '23514', 'no payout details yet');
select tests.logout();
insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (:'o_id', 'upi', 'Omkar Owner', 'omkar.owner@okaxis');
insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (:'p_id', 'upi', 'Priya Partner', 'priya.partner@okaxis');
select tests.login(:'o_id');
select tests.expect_error('select public.request_wallet_withdrawal(40)', '23514', 'owner below the minimum');
select tests.expect_error('select public.request_wallet_withdrawal(150)', '23514', 'owner above the cap');
select tests.expect_error('select public.request_wallet_withdrawal(50.555)', '23514', 'paise only');
select public.request_wallet_withdrawal(50) as id \gset wd_o_
select tests.expect_error('select public.request_wallet_withdrawal(50)', '23514', 'one open request at a time');
select tests.logout();
select tests.assert((select balance from public.wallets where user_id = :'o_id') = 0
  and (select status = 'requested' and destination = 'UPI omkar.owner@okaxis' from public.wallet_withdrawals where id = :'wd_o_id'),
  'owner withdrawal debited at once, destination copied');
select tests.login(:'o_id');
select public.cancel_wallet_withdrawal(:'wd_o_id');
select tests.logout();
select tests.assert((select balance from public.wallets where user_id = :'o_id') = 50
  and (select status = 'cancelled' from public.wallet_withdrawals where id = :'wd_o_id'), 'owner cancels, money back');

select tests.login(:'p_id');
select tests.expect_error('select public.request_wallet_withdrawal(450)', '23514', 'partner below the minimum');
select tests.expect_error('select public.request_wallet_withdrawal(650)', '23514', 'partner above the balance');
select public.request_wallet_withdrawal(600) as id \gset wd_p_
select tests.expect_error(format('select public.review_wallet_withdrawal(%L, true, %L)', :'wd_p_id', 'UTR1'), '42501', 'partner marks own withdrawal paid');
select tests.logout();
select tests.assert((select balance from public.wallets where user_id = :'p_id') = 0, 'partner withdraws the whole balance');

select tests.login(:'adm_id');
select tests.expect_error(format('select public.review_wallet_withdrawal(%L, true, %L)', :'wd_p_id', 'x'), '23514', 'paid needs a UTR');
select tests.expect_error(format('select public.review_wallet_withdrawal(%L, false, null, null)', :'wd_p_id'), '23514', 'reject needs a reason');
select public.review_wallet_withdrawal(:'wd_p_id', true, 'UTR77665544');
select tests.expect_error(format('select public.review_wallet_withdrawal(%L, false, null, %L)', :'wd_p_id', 'oops'), '23514', 'paid cannot be rejected');
select tests.logout();
select tests.assert((select status = 'paid' and reference = 'UTR77665544' and reviewed_by = :'adm_id' from public.wallet_withdrawals where id = :'wd_p_id')
  and exists (select 1 from public.audit_log where action = 'wallet.withdraw_paid' and entity_id = :'wd_p_id')
  and exists (select 1 from public.notifications where user_id = :'p_id' and title = 'Wallet withdrawal sent'), 'paid, audited, partner told');

-- A rejected withdrawal goes back to the wallet.
select tests.login(:'o_id');
select public.request_wallet_withdrawal(50) as id \gset wd_o2_
select tests.logout();
select tests.login(:'adm_id');
select public.review_wallet_withdrawal(:'wd_o2_id', false, null, 'UPI ID did not match the name');
select tests.logout();
select tests.assert((select balance from public.wallets where user_id = :'o_id') = 50
  and (select status = 'rejected' from public.wallet_withdrawals where id = :'wd_o2_id'), 'rejected withdrawal returns the money');

-- 5. Admin controls: only admins; freeze stops spending and withdrawing.
select tests.login(:'t_id');
select tests.expect_error(format($q$select public.admin_wallet_adjust(%L, 1000, 'gift to myself')$q$, :'t_id'), '42501', 'user credits own wallet');
select tests.expect_error(format($q$select public.admin_set_wallet_frozen(%L, false)$q$, :'t_id'), '42501', 'user unfreezes');
select tests.expect_error('select * from public.admin_wallet_totals()', '42501', 'user reads totals');
select tests.logout();
select tests.login(:'adm_id');
select tests.expect_error(format($q$select public.admin_wallet_adjust(%L, 10, '')$q$, :'t_id'), '23514', 'adjust needs a reason');
select tests.expect_error(format($q$select public.admin_wallet_adjust(%L, -1000, 'too much')$q$, :'t_id'), '23514', 'admin debit cannot go below zero');
select tests.expect_error(format($q$select public.admin_set_wallet_frozen(%L, true, null)$q$, :'o_id'), '23514', 'freeze needs a reason');
select public.admin_set_wallet_frozen(:'o_id', true, 'Checking referrals');
select public.admin_set_wallet_frozen(:'t_id', true, 'Checking referrals');
select tests.logout();
select tests.login(:'o_id');
select tests.expect_error('select public.request_wallet_withdrawal(50)', '42501', 'frozen wallet cannot withdraw');
select tests.logout();
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 399, 100, 'paysharp', 'sr_w_frozen')$q$, :'b1_id', :'t_id', :'o_id'), '42501', 'frozen wallet cannot pay');
select tests.login(:'adm_id');
select public.admin_set_wallet_frozen(:'o_id', false, null);
select public.admin_set_wallet_frozen(:'t_id', false, null);
select tests.assert((select total_balance = 300 and open_withdrawals = 0 and paid_withdrawal_amount = 600 and spent_on_bookings = 100
  from public.admin_wallet_totals()), 'admin totals');
select tests.logout();

-- An approved reward rejected later is taken back from the wallet.
select tests.login(:'adm_id');
select public.review_referral_reward(:'rw_t_id', false, 'Owner was a duplicate account');
select tests.logout();
select tests.assert((select balance from public.wallets where user_id = :'t_id') = 100
  and exists (select 1 from public.wallet_entries where reward_id = :'rw_t_id' and kind = 'reward_reversal' and amount = -50), 'reward reversal');

-- 6. Account deletion forfeits the balance; an asked-for withdrawal stays payable.
select tests.login(:'o_id');
select public.request_wallet_withdrawal(50) as id \gset wd_o3_
select tests.logout();
select tests.login(:'adm_id');
select public.admin_wallet_adjust(:'o_id', 30, 'Extra credit before deletion');
select tests.logout();
update public.profiles set deleted_at = now(), phone = null, email = null, is_active = false where id = :'o_id';
select tests.assert((select balance from public.wallets where user_id = :'o_id') = 0
  and exists (select 1 from public.wallet_entries where user_id = :'o_id' and kind = 'account_closed' and amount = -30)
  and (select status = 'requested' from public.wallet_withdrawals where id = :'wd_o3_id'), 'deleted account: balance forfeited, open withdrawal kept');

select tests.assert(not exists (
  select 1 from public.wallets w
   where w.balance <> (select coalesce(sum(amount), 0) from public.wallet_entries e where e.user_id = w.user_id)
), 'every balance still equals the sum of its ledger');

rollback;
