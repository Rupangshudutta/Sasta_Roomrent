-- Supabase Advisor follow-up (issue #40).
-- 1. The nine SECURITY DEFINER RPCs that signed-in users may call are kept on purpose: each
--    checks the caller inside Postgres. These tests fail if one of them stops refusing a
--    signed-in user who is not allowed to use it.
-- 2. Index changes from 0032: the redundant fingerprint index is gone, the index the
--    duplicate check uses stays, and the foreign-key and list indexes the advisor reports as
--    "unused" before launch are still there.
-- 3. Mumbai review (issue #56, 0038): the two retired referral payout RPCs are gone and the
--    admin wallet totals run as SECURITY INVOKER, still refused to everyone but an admin.
begin;

select tests.create_user('ag-t@test.local', '{"first_name":"Tina","phone":"9000000201"}') as id \gset t_
select tests.create_user('ag-o@test.local', '{"role":"owner","first_name":"Om","phone":"9000000202"}') as id \gset o_
select tests.create_user('ag-a@test.local', '{"first_name":"Asha"}') as id \gset a_
update public.profiles set role = 'admin' where id = :'a_id';
select id as id from public.cities where slug = 'pune' \gset city_

insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status)
values (:'o_id', 'Advisor guard pending room', 'single_room', 8000, '1 Test Lane', 'Baner', :'city_id', 'Maharashtra', '411045', '9000000202', 'pending')
returning id \gset pend_
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Advisor guard live room', 'single_room', 8500, '2 Test Lane', 'Baner', :'city_id', 'Maharashtra', '411045', '9000000202', 'approved', now())
returning id \gset live_
insert into public.contact_messages (name, email, message) values ('Visitor', 'visitor@test.local', 'Hello there team')
returning id \gset msg_

-- 1. Admin-only RPCs refuse a signed-in tenant and a signed-in owner.
select tests.login(:'t_id');
select tests.expect_error(format('select public.approve_listing(%L)', :'pend_id'), '42501', 'tenant approves listing');
select tests.expect_error(format('select public.reject_listing(%L, ''nope'')', :'pend_id'), '42501', 'tenant rejects listing');
select tests.expect_error(format('select public.set_listing_featured(%L, true)', :'live_id'), '42501', 'tenant features listing');
select tests.expect_error(format('select public.set_user_active(%L, false)', :'o_id'), '42501', 'tenant blocks a user');
select tests.expect_error(format('select public.set_user_role(%L, ''admin'')', :'t_id'), '42501', 'tenant makes self admin');
select tests.expect_error(format('select public.set_review_visibility(%L, false, ''x'')', gen_random_uuid()), '42501', 'tenant hides a review');
select tests.expect_error(format('select public.mark_contact_message(%s, true)', :'msg_id'), '42501', 'tenant marks contact message');
select tests.expect_error('select public.request_city(''Nashik'', ''Maharashtra'')', '42501', 'tenant adds a city');
select tests.logout();

select tests.login(:'o_id');
select tests.expect_error(format('select public.approve_listing(%L)', :'pend_id'), '42501', 'owner approves own listing');
select tests.expect_error(format('select public.reject_listing(%L, ''nope'')', :'pend_id'), '42501', 'owner rejects listing');
select tests.expect_error(format('select public.set_listing_featured(%L, true)', :'live_id'), '42501', 'owner features own listing');
select tests.expect_error(format('select public.set_user_active(%L, false)', :'t_id'), '42501', 'owner blocks a user');
select tests.expect_error(format('select public.set_user_role(%L, ''admin'')', :'o_id'), '42501', 'owner makes self admin');
select tests.expect_error(format('select public.set_review_visibility(%L, false, ''x'')', gen_random_uuid()), '42501', 'owner hides a review');
select tests.expect_error(format('select public.mark_contact_message(%s, true)', :'msg_id'), '42501', 'owner marks contact message');
select tests.logout();

-- Nothing changed through the refused calls.
select tests.assert((select status = 'pending' from public.properties where id = :'pend_id'), 'pending listing untouched');
select tests.assert((select not is_featured from public.properties where id = :'live_id'), 'live listing not featured');
select tests.assert((select role = 'tenant' and is_active from public.profiles where id = :'t_id'), 'tenant role and status untouched');
select tests.assert((select role = 'owner' and is_active from public.profiles where id = :'o_id'), 'owner role and status untouched');
select tests.assert((select not is_read from public.contact_messages where id = :'msg_id'), 'contact message still unread');

-- The same calls still work for an admin, so the guard is the role check and not a broken grant.
select tests.login(:'a_id');
select public.set_listing_featured(:'live_id', true);
select public.mark_contact_message(:'msg_id', true);
select tests.logout();
select tests.assert((select is_featured from public.properties where id = :'live_id'), 'admin features listing');
select tests.assert((select is_read and handled_by = :'a_id' from public.contact_messages where id = :'msg_id'), 'admin marks message read');

-- Visitors (anon) cannot call any of the nine.
select tests.assert(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('approve_listing', 'get_booking_contacts', 'mark_contact_message', 'reject_listing', 'request_city',
                       'set_listing_featured', 'set_review_visibility', 'set_user_active', 'set_user_role')
     and has_function_privilege('anon', p.oid, 'execute')
), 'anon cannot execute the audited RPCs');

-- 2. Indexes (0032).
select tests.assert(to_regclass('public.property_photos_phash_idx') is null, 'redundant phash index dropped');
select tests.assert(to_regclass('public.property_photos_property_phash_idx') is not null, 'per-listing phash index kept');
select tests.assert((
  select count(*) from unnest(array[
    'audit_log_actor_idx', 'audit_log_created_idx', 'bookings_property_idx', 'bookings_tenant_idx',
    'contact_messages_handled_by_idx', 'favorites_property_idx', 'payment_events_gateway_order_idx',
    'payments_booking_idx', 'payments_payee_idx', 'payments_payer_idx', 'properties_approved_by_idx',
    'properties_demo_idx', 'properties_locality_trgm_idx', 'properties_search_idx',
    'property_amenities_amenity_idx', 'reviews_booking_idx']) i
   where to_regclass('public.' || i) is not null
) = 16, 'indexes kept on purpose are still there');

-- 3. Definer clean-up (0038).
select tests.assert(to_regprocedure('public.record_referral_payout(uuid, text)') is null, 'retired payout RPC dropped');
select tests.assert(to_regprocedure('public.admin_referral_balances(integer, integer)') is null, 'retired balances RPC dropped');
select tests.assert(not (select prosecdef from pg_proc where oid = 'public.admin_wallet_totals()'::regprocedure),
                    'admin wallet totals run as invoker');
select tests.assert((
  select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
) = 17, 'signed-in users reach 17 SECURITY DEFINER RPCs (Advisor count after #56)');

-- As invoker the totals still cover every wallet for an admin (RLS lets admins read all rows),
-- and a tenant or owner is still refused instead of getting their own partial totals.
insert into public.wallets (user_id, balance) values (:'t_id', 120), (:'o_id', 80);
select tests.login(:'a_id');
select tests.assert((select total_balance = 200 and wallets_with_balance = 2 from public.admin_wallet_totals()),
                    'admin totals include other users');
select tests.logout();
select tests.login(:'t_id');
select tests.expect_error('select * from public.admin_wallet_totals()', '42501', 'tenant reads wallet totals');
select tests.logout();
select tests.login(:'o_id');
select tests.expect_error('select * from public.admin_wallet_totals()', '42501', 'owner reads wallet totals');
select tests.logout();

rollback;
