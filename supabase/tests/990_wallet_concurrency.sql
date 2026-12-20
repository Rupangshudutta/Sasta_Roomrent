-- 0036: wallet money cannot be spent twice by requests that arrive together (issue #46).
-- Two real sessions (dblink): the first takes the wallet lock and waits; the second must block
-- on it, then fail once the first commits. Runs last and COMMITS its fixtures, because a
-- second session cannot see uncommitted rows. The test database is thrown away afterwards.
-- In the tests schema, so it never shows up in the API schema or the generated types.
create extension if not exists dblink schema tests;
set search_path = "$user", public, tests;

select id as id from public.cities where slug = 'hyderabad' \gset city_
select tests.create_user('cc-t@test.local', '{"first_name":"Chandra","phone":"9000000901"}') as id \gset t_
select tests.create_user('cc-o@test.local', '{"role":"owner","first_name":"Charu","phone":"9000000902"}') as id \gset o_
select tests.create_user('cc-p@test.local', '{"role":"partner","first_name":"Chitra","phone":"9000000903"}') as id \gset p_
update public.partner_profiles set status = 'approved' where user_id = :'p_id';
insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (:'p_id', 'upi', 'Chitra P', 'chitra.p@okaxis');
select private.wallet_post(:'t_id', 'admin_credit', 100, 'Concurrency test');
select private.wallet_post(:'p_id', 'admin_credit', 600, 'Concurrency test');

insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Concurrency room one', 'single_room', 9000, 9000, '1 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000902', 'approved', now()),
       (:'o_id', 'Concurrency room two', 'single_room', 9000, 9000, '2 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000902', 'approved', now());
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months, status)
select id, :'t_id', current_date + 5, 3, 'pending' from public.properties where title like 'Concurrency room %';
update public.bookings set status = 'accepted' where tenant_id = :'t_id';
select id as id from public.bookings b where tenant_id = :'t_id' order by id limit 1 \gset b1_
select id as id from public.bookings b where tenant_id = :'t_id' order by id desc limit 1 \gset b2_

select dblink_connect('c1', format('dbname=%s user=postgres', current_database()));
select dblink_connect('c2', format('dbname=%s user=postgres', current_database()));

-- 1. Two booking tokens for two bookings, each using the whole Rs 100, at the same moment.
select dblink_exec('c1', 'begin');
select dblink_exec('c1', format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 399, 100, 'paysharp', 'sr_cc_1')$q$, :'b1_id', :'t_id', :'o_id'));
select dblink_send_query('c2', format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, wallet_amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 399, 100, 'paysharp', 'sr_cc_2')$q$, :'b2_id', :'t_id', :'o_id'));
select pg_sleep(0.5);
select tests.assert(dblink_is_busy('c2') = 1, 'second checkout waits for the wallet lock');
select dblink_exec('c1', 'commit');
select * from dblink_get_result('c2', false) as r(x text);
select tests.assert(dblink_error_message('c2') like '%not enough money in the wallet%', 'second checkout refused once the first took the money');
select * from dblink_get_result('c2', false) as r(x text);
select tests.assert((select balance from public.wallets where user_id = :'t_id') = 0
  and (select count(*) from public.payments where payer_id = :'t_id' and wallet_state = 'held') = 1
  and (select count(*) from public.wallet_entries where user_id = :'t_id' and kind = 'booking_spend') = 1,
  'only one checkout took wallet money');

-- 2. Two withdrawals of the whole balance at the same moment.
select * from dblink('c1', format($q$select set_config('request.jwt.claims', %L, false), set_config('request.jwt.claim.sub', %L, false)$q$,
  json_build_object('sub', :'p_id', 'role', 'authenticated')::text, :'p_id')) as r(a text, b text);
select * from dblink('c2', format($q$select set_config('request.jwt.claims', %L, false), set_config('request.jwt.claim.sub', %L, false)$q$,
  json_build_object('sub', :'p_id', 'role', 'authenticated')::text, :'p_id')) as r(a text, b text);
select dblink_exec('c1', 'begin');
select dblink_exec('c1', 'set local role authenticated');
select * from dblink('c1', 'select public.request_wallet_withdrawal(600)::text') as r(id text);
select dblink_send_query('c2', 'set role authenticated; select public.request_wallet_withdrawal(600)::text');
select pg_sleep(0.5);
select tests.assert(dblink_is_busy('c2') = 1, 'second withdrawal waits for the wallet lock');
select dblink_exec('c1', 'commit');
select * from dblink_get_result('c2', false) as r(x text);
select * from dblink_get_result('c2', false) as r(x text);
select tests.assert(dblink_error_message('c2') like '%already have a withdrawal waiting%', 'second withdrawal refused');
select tests.assert((select balance from public.wallets where user_id = :'p_id') = 0
  and (select count(*) from public.wallet_withdrawals where user_id = :'p_id') = 1, 'only one withdrawal');

select dblink_disconnect('c1');
select dblink_disconnect('c2');

select tests.assert(not exists (
  select 1 from public.wallets w
   where w.balance <> (select coalesce(sum(amount), 0) from public.wallet_entries e where e.user_id = w.user_id)
), 'balances equal their ledgers after concurrent requests');
