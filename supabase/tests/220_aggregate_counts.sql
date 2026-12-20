-- 0035: counts and totals computed in Postgres (issue #44). The Data API stops at 1,000 rows,
-- so each count here is checked with more than 1,000 rows behind it.
begin;

select id as id from public.cities where slug = 'pune' \gset city_
select tests.create_user('agg-o@test.local', '{"role":"owner","first_name":"Ojas","phone":"9000000301"}') as id \gset o_
select tests.create_user('agg-t@test.local', '{"first_name":"Tara","phone":"9000000302"}') as id \gset t_
select tests.create_user('agg-a@test.local', '{"first_name":"Anil"}') as id \gset a_
update public.profiles set role = 'admin' where id = :'a_id';

-- 1,200 room seekers, 3 of them blocked.
insert into auth.users (id, email, raw_user_meta_data)
select gen_random_uuid(), 'agg-bulk-' || g || '@test.local', '{}'::jsonb from generate_series(1, 1200) g;
update public.profiles set is_active = false
 where id in (select id from public.profiles where email like 'agg-bulk-%' order by email limit 3);

insert into public.properties (owner_id, title, property_type, rent_amount, total_rooms, available_rooms, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Aggregate test room', 'single_room', 9000, 5, 5, '1 Count Lane', 'Baner', :'city_id', 'Maharashtra', '411045', '9000000301', 'approved', now())
returning id \gset prop_

-- 1,100 booking requests on the owner's listing, one per bulk seeker, plus one by Tara.
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months)
select :'prop_id', p.id, current_date + 7, 1
  from public.profiles p where p.email like 'agg-bulk-%' order by p.email limit 1100;
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months)
values (:'prop_id', :'t_id', current_date + 7, 1) returning id \gset b_

-- 1,050 open orders of Rs 499 (one per bulk booking) and one paid one on Tara's booking.
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id)
select b.id, b.tenant_id, b.owner_id, 'booking_token', 499, 'paysharp', 'agg_order_' || b.id
  from public.bookings b where b.property_id = :'prop_id' and b.tenant_id <> :'t_id' limit 1050;
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, status, gateway_payment_id, paid_at)
values (:'b_id', :'t_id', :'o_id', 'booking_token', 499, 'paysharp', 'agg_order_paid', 'paid', 'agg_pay_1', now());

-- Expected values straight from the tables (superuser, no RLS), to compare with.
select count(*) as n from public.profiles \gset users_
select count(*) as n from public.profiles where role = 'tenant' \gset tenants_
select count(*) as n from public.profiles where not is_active \gset blocked_
select count(*) as n from public.properties where status = 'approved' \gset approved_
select count(*) as n from public.bookings where status = 'pending' \gset pending_
select coalesce(sum(amount), 0) as amount from public.payments where status = 'created' \gset created_
select coalesce(sum(amount), 0) as amount from public.payments where status = 'paid' \gset paid_
select tests.assert(:users_n > 1000 and :pending_n > 1000 and (select count(*) from public.payments) > 1000,
  'test data is past the 1,000-row cap');

-- 1. Admin overview counts
select tests.login(:'a_id');
select tests.assert((select sum(n) from public.admin_overview_counts() where metric = 'user_role') = :users_n, 'admin: every user counted');
select tests.assert((select n from public.admin_overview_counts() where metric = 'user_role' and bucket = 'tenant') = :tenants_n, 'admin: tenants');
select tests.assert((select n from public.admin_overview_counts() where metric = 'user_role' and bucket = 'admin') >= 1, 'admin: admins');
select tests.assert((select n from public.admin_overview_counts() where metric = 'user_blocked') = :blocked_n, 'admin: blocked');
select tests.assert((select n from public.admin_overview_counts() where metric = 'listing_status' and bucket = 'approved') = :approved_n, 'admin: live listings');
select tests.assert((select n from public.admin_overview_counts() where metric = 'booking_status' and bucket = 'pending') = :pending_n, 'admin: pending bookings');

-- 2. Admin payment totals
select tests.assert((select amount from public.admin_payment_totals() where status = 'created') = :created_amount, 'admin: unpaid total');
select tests.assert((select amount from public.admin_payment_totals() where status = 'paid') = :paid_amount, 'admin: paid total');
select tests.assert((select amount from public.admin_payment_totals() where status = 'created') = 1050 * 499, 'admin: unpaid total is every order');
select tests.logout();

-- 3. Only admins get the admin numbers; anon cannot call any of them.
select tests.login(:'o_id');
select tests.expect_error('select * from public.admin_overview_counts()', '42501', 'owner reads admin counts');
select tests.expect_error('select * from public.admin_payment_totals()', '42501', 'owner reads payment totals');
select tests.logout();
select tests.assert(not has_function_privilege('anon', 'public.admin_overview_counts()', 'execute')
  and not has_function_privilege('anon', 'public.admin_payment_totals()', 'execute')
  and not has_function_privilege('anon', 'public.my_booking_counts(text)', 'execute'), 'anon cannot call them');
select tests.assert(not (select prosecdef from pg_proc where oid = 'public.admin_overview_counts()'::regprocedure)
  and not (select prosecdef from pg_proc where oid = 'public.admin_payment_totals()'::regprocedure)
  and not (select prosecdef from pg_proc where oid = 'public.my_booking_counts(text)'::regprocedure),
  'all three are security invoker, so RLS still applies');

-- 4. My booking counts: the owner sees requests on their listings, a seeker only their own.
select tests.login(:'o_id');
select tests.assert((select n from public.my_booking_counts('owner') where status = 'pending') = 1101, 'owner: every request on their listing');
select tests.assert(not exists (select 1 from public.my_booking_counts('tenant')), 'owner made no requests');
select tests.expect_error($q$select * from public.my_booking_counts('admin')$q$, '22023', 'unknown party');
select tests.logout();
select tests.login(:'t_id');
select tests.assert((select n from public.my_booking_counts('tenant') where status = 'pending') = 1, 'seeker: only their own request');
select tests.assert(not exists (select 1 from public.my_booking_counts('owner')), 'seeker owns no listing');
select tests.logout();
-- An admin's own counts stay their own, though RLS lets admins read every booking.
select tests.login(:'a_id');
select tests.assert(not exists (select 1 from public.my_booking_counts('owner')), 'admin: own counts only');
select tests.logout();

rollback;
