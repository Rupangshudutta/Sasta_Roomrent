-- RLS consolidation (0024) and service-role-only RPCs (0023): the merged policies keep every
-- access path (owner, admin, visitor), the role helpers' definer logic lives in `private`,
-- and the Advisor rules hold so new overlaps or exposed definer functions fail here first.
begin;

-- Performance Advisor rule: at most one permissive policy per table, role and action.
select tests.assert(not exists (
  select 1
    from pg_policies p
   cross join lateral unnest(p.roles) as r(role_name)
   cross join lateral unnest(case p.cmd when 'ALL' then array['SELECT', 'INSERT', 'UPDATE', 'DELETE']
                                        else array[p.cmd] end) as c(cmd)
   where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
   group by p.tablename, r.role_name, c.cmd
  having count(*) > 1
), 'one permissive policy per table, role and action');

-- Security Advisor rules: no definer helper or counter in the API schema for anon, and
-- signed-in users reach only the audited admin/party RPCs (each re-checks access inside).
select tests.assert((select prosecdef from pg_proc where oid = 'private.is_admin()'::regprocedure)
                and (select prosecdef from pg_proc where oid = 'private.current_user_role()'::regprocedure),
                    'private role helpers are security definer');
select tests.assert(not (select prosecdef from pg_proc where oid = 'public.is_admin()'::regprocedure)
                and not (select prosecdef from pg_proc where oid = 'public.current_user_role()'::regprocedure),
                    'public role helpers are security invoker wrappers');
select tests.assert(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
), 'anon can execute no SECURITY DEFINER function in public');
select tests.assert((
  select array_agg(p.proname::text order by p.proname)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
) = array['admin_referral_balances', 'admin_set_wallet_frozen', 'admin_wallet_adjust', 'admin_wallet_totals',
          'approve_listing', 'cancel_wallet_withdrawal', 'get_booking_contacts', 'mark_contact_message',
          'record_referral_payout', 'reject_listing', 'request_city', 'request_wallet_withdrawal', 'review_partner',
          'review_referral_reward', 'review_wallet_withdrawal', 'set_listing_featured', 'set_review_visibility',
          'set_user_active', 'set_user_role', 'update_referral_lead'],
  'signed-in users can execute only the audited SECURITY DEFINER RPCs');
select tests.assert(not has_function_privilege('authenticated', 'public.consume_rate_limit(text, integer, integer)', 'execute')
                and not has_function_privilege('anon', 'public.increment_property_view(uuid)', 'execute')
                and has_function_privilege('service_role', 'public.consume_rate_limit(text, integer, integer)', 'execute')
                and has_function_privilege('service_role', 'public.increment_property_view(uuid)', 'execute'),
                    'rate limiter and view counter are service-role only');

select tests.create_user('rls-o@test.local', '{"role":"owner","first_name":"Olga","phone":"9000000061","business_name":"Olga Homes"}') as id \gset o_
select tests.create_user('rls-o2@test.local', '{"role":"owner","first_name":"Omar","phone":"9000000062"}') as id \gset o2_
select tests.create_user('rls-t@test.local', '{"first_name":"Tara","last_name":"Iyer","phone":"9000000063"}') as id \gset t_
select tests.create_user('rls-a@test.local', '{"first_name":"Ada"}') as id \gset a_
update public.profiles set role = 'admin' where id = :'a_id';
select id as id from public.cities where slug = 'pune' \gset city_
select id as id from public.amenities where slug = 'wifi' \gset wifi_

insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Aundh room for rls test', 'single_room', 9500, '1 Lane', 'Aundh', :'city_id', 'Maharashtra', '411007', '9000000061', 'approved', now())
returning id \gset live_
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status)
values (:'o_id', 'Draft room for rls test', 'single_room', 9000, '2 Lane', 'Aundh', :'city_id', 'Maharashtra', '411007', '9000000061', 'draft')
returning id \gset draft_

-- role helpers resolve through private for every role
select tests.login(:'a_id');
select tests.assert(public.is_admin() and private.is_admin() and public.current_user_role() = 'admin', 'admin resolves as admin');
select tests.logout();
select tests.login(:'o_id');
select tests.assert(not public.is_admin() and public.current_user_role() = 'owner', 'owner resolves as owner');
select tests.logout();
select tests.anon();
select tests.assert(not public.is_admin() and public.current_user_role() is null, 'anon has no role');
select tests.logout();

-- properties: visitors see live listings; owner and admin also see drafts and may edit
select tests.anon();
select tests.assert((select count(*) from public.properties where id in (:'live_id', :'draft_id')) = 1, 'anon sees only the live listing');
select tests.logout();
select tests.login(:'o2_id');
select tests.assert((select count(*) from public.properties where id in (:'live_id', :'draft_id')) = 1, 'another owner sees only the live listing');
update public.properties set title = 'Taken over title' where id = :'live_id';
select tests.logout();
select tests.assert((select title from public.properties where id = :'live_id') = 'Aundh room for rls test', 'another owner cannot edit the listing');
select tests.login(:'o_id');
select tests.assert((select count(*) from public.properties where id in (:'live_id', :'draft_id')) = 2, 'owner sees own draft');
update public.properties set title = 'Draft room for rls test, owner edit' where id = :'draft_id';
select tests.assert((select title from public.properties where id = :'draft_id') = 'Draft room for rls test, owner edit', 'owner edits own listing');
select tests.logout();
select tests.login(:'a_id');
select tests.assert((select count(*) from public.properties where id in (:'live_id', :'draft_id')) = 2, 'admin sees every listing');
update public.properties set title = 'Draft room for rls test, admin edit' where id = :'draft_id';
select tests.assert((select title from public.properties where id = :'draft_id') = 'Draft room for rls test, admin edit', 'admin edits any listing');
select tests.logout();

-- property_photos: owner and admin write; visitors see photos of live listings only
select tests.login(:'o_id');
insert into public.property_photos (property_id, storage_path) values (:'live_id', :'o_id' || '/' || :'live_id' || '/a.jpg');
insert into public.property_photos (property_id, storage_path) values (:'draft_id', :'o_id' || '/' || :'draft_id' || '/c.jpg');
select tests.assert((select count(*) from public.property_photos where property_id in (:'live_id', :'draft_id')) = 2, 'owner adds and sees photos');
select tests.logout();
select tests.login(:'o2_id');
select tests.expect_error(format('insert into public.property_photos (property_id, storage_path) values (%L, %L)', :'live_id', 'x/y/z.jpg'), '42501', 'another owner adds a photo');
delete from public.property_photos where property_id = :'live_id';
select tests.assert((select count(*) from public.property_photos where property_id = :'draft_id') = 0, 'another owner cannot see draft photos');
select tests.logout();
select tests.assert((select count(*) from public.property_photos where property_id = :'live_id') = 1, 'another owner cannot delete photos');
select tests.login(:'a_id');
insert into public.property_photos (property_id, storage_path, sort_order) values (:'live_id', :'o_id' || '/' || :'live_id' || '/b.jpg', 1);
update public.property_photos set sort_order = 5 where storage_path = :'o_id' || '/' || :'live_id' || '/b.jpg';
delete from public.property_photos where storage_path = :'o_id' || '/' || :'live_id' || '/a.jpg';
select tests.assert((select count(*) from public.property_photos where property_id = :'draft_id') = 1, 'admin sees draft photos');
select tests.logout();
select tests.assert((select count(*) = 1 and min(sort_order) = 5 from public.property_photos where property_id = :'live_id'), 'admin adds, reorders and deletes photos');
select tests.anon();
select tests.assert((select count(*) from public.property_photos where property_id = :'live_id') = 1, 'anon sees photos of a live listing');
select tests.assert((select count(*) from public.property_photos where property_id = :'draft_id') = 0, 'anon cannot see draft photos');
select tests.logout();

-- property_amenities: the owner replaces them; admins never had write access here
select tests.login(:'o_id');
insert into public.property_amenities (property_id, amenity_id) values (:'draft_id', :'wifi_id');
select tests.assert((select count(*) from public.property_amenities where property_id = :'draft_id') = 1, 'owner adds an amenity');
select tests.logout();
select tests.anon();
select tests.assert((select count(*) from public.property_amenities where property_id = :'draft_id') = 0, 'anon cannot see draft amenities');
select tests.logout();
select tests.login(:'o2_id');
select tests.expect_error(format('insert into public.property_amenities (property_id, amenity_id) values (%L, %s)', :'live_id', :'wifi_id'), '42501', 'another owner adds an amenity');
select tests.logout();
select tests.login(:'a_id');
select tests.assert((select count(*) from public.property_amenities where property_id = :'draft_id') = 1, 'admin sees draft amenities');
select tests.expect_error(format('insert into public.property_amenities (property_id, amenity_id) values (%L, %s)', :'live_id', :'wifi_id'), '42501', 'admin cannot write amenities (unchanged)');
select tests.logout();
select tests.login(:'o_id');
delete from public.property_amenities where property_id = :'draft_id';
select tests.assert((select count(*) from public.property_amenities where property_id = :'draft_id') = 0, 'owner removes amenities');
select tests.logout();

-- reference data: admins insert, edit and delete; everyone else only reads
select tests.login(:'t_id');
select tests.expect_error('insert into public.cities (slug, name, state) values (''testpur'', ''Testpur'', ''Testland'')', '42501', 'non-admin adds a city');
select tests.assert((select count(*) from public.cities where slug = 'pune') = 1, 'users read cities');
select tests.logout();
select tests.login(:'a_id');
insert into public.cities (slug, name, state) values ('testpur', 'Testpur', 'Testland');
update public.cities set name = 'Testpur City' where slug = 'testpur';
select tests.assert((select name from public.cities where slug = 'testpur') = 'Testpur City', 'admin adds and edits a city');
delete from public.cities where slug = 'testpur';
select tests.assert(not exists (select 1 from public.cities where slug = 'testpur'), 'admin deletes a city');
select tests.logout();

-- profiles and owner profiles: own row or admin
select tests.login(:'t_id');
update public.profiles set first_name = 'Hijacked' where id = :'o_id';
select tests.assert((select count(*) from public.owner_profiles) = 0, 'a tenant sees no owner profiles');
select tests.logout();
select tests.assert((select first_name from public.profiles where id = :'o_id') = 'Olga', 'users cannot edit other profiles');
select tests.login(:'o2_id');
select tests.assert((select count(*) from public.owner_profiles where user_id = :'o_id') = 0, 'another owner cannot read the owner profile');
select tests.logout();
select tests.login(:'o_id');
update public.owner_profiles set business_name = 'Olga Homes Pune' where user_id = :'o_id';
select tests.assert((select business_name from public.owner_profiles where user_id = :'o_id') = 'Olga Homes Pune', 'owner edits own owner profile');
select tests.logout();
select tests.login(:'a_id');
update public.profiles set first_name = 'Tara K' where id = :'t_id';
update public.owner_profiles set about = 'Checked by admin' where user_id = :'o_id';
select tests.assert((select count(*) from public.owner_profiles where user_id = :'o_id') = 1, 'admin reads owner profiles');
select tests.logout();
select tests.assert((select first_name from public.profiles where id = :'t_id') = 'Tara K', 'admin edits any profile');
select tests.assert((select about from public.owner_profiles where user_id = :'o_id') = 'Checked by admin', 'admin edits any owner profile');

-- bookings, booking names and reviews: parties and admins
select tests.login(:'t_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'live_id', :'t_id', current_date + 3, 2) returning id \gset b_
select tests.logout();
select tests.login(:'o_id');
update public.bookings set status = 'accepted' where id = :'b_id';
update public.bookings set status = 'active' where id = :'b_id';
select tests.assert((select count(*) from public.bookings where id = :'b_id') = 1, 'owner sees bookings of own listing');
select tests.logout();
select tests.login(:'t_id');
select tests.assert((select count(*) from public.bookings where id = :'b_id') = 1, 'tenant sees own booking');
insert into public.reviews (property_id, booking_id, tenant_id, rating, comment) values (:'live_id', :'b_id', :'t_id', 4, 'Good light') returning id \gset r_
select tests.logout();
select tests.login(:'o2_id');
select tests.assert((select count(*) from public.bookings where id = :'b_id') = 0, 'outsiders see no booking');
select tests.logout();
select tests.login(:'a_id');
select tests.assert((select count(*) from public.bookings where id = :'b_id') = 1, 'admin sees every booking');
select tests.assert((select tenant_first_name from public.booking_party_names where booking_id = :'b_id') = 'Tara K', 'admin sees booking names');
select public.set_review_visibility(:'r_id', false, 'rls test');
update public.reviews set title = 'Moderated title' where id = :'r_id';
select tests.assert((select count(*) from public.reviews where id = :'r_id') = 1, 'admin sees hidden reviews');
select tests.logout();
select tests.assert((select title from public.reviews where id = :'r_id') = 'Moderated title', 'admin edits a review');
select tests.anon();
select tests.assert((select count(*) from public.reviews where id = :'r_id') = 0, 'anon cannot see a hidden review');
select tests.logout();
select tests.login(:'o2_id');
select tests.assert((select count(*) from public.reviews where id = :'r_id') = 0, 'outsiders cannot see a hidden review');
delete from public.reviews where id = :'r_id';
select tests.logout();
select tests.assert((select count(*) from public.reviews where id = :'r_id') = 1, 'outsiders cannot delete a review');
select tests.login(:'t_id');
select tests.assert((select count(*) from public.reviews where id = :'r_id') = 1, 'author sees own hidden review');
update public.reviews set comment = 'Good light, quiet street' where id = :'r_id';
select tests.assert((select comment from public.reviews where id = :'r_id') = 'Good light, quiet street', 'author edits own review');
delete from public.reviews where id = :'r_id';
select tests.logout();
select tests.assert((select count(*) from public.reviews where id = :'r_id') = 0, 'author deletes own review');

rollback;
