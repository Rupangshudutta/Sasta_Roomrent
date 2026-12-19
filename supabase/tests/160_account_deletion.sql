-- Account deletion (0028): who may call it, what blocks it, what is removed and what is kept.
begin;

select tests.create_user('del-t1@test.local', '{"first_name":"Del","last_name":"Tenant","phone":"9000000061"}') as id \gset t1_
select tests.create_user('del-t2@test.local', '{"first_name":"Other","last_name":"Tenant","phone":"9000000062"}') as id \gset t2_
select tests.create_user('del-x@test.local', '{"first_name":"Blocking","last_name":"Tenant","phone":"9000000063"}') as id \gset x_
select tests.create_user('del-o@test.local', '{"role":"owner","first_name":"Del","last_name":"Owner","phone":"9000000064","business_name":"Del Rooms"}') as id \gset o_
select tests.create_user('del-adm@test.local', '{"first_name":"Admin"}') as id \gset adm_
update public.profiles set role = 'admin' where id = :'adm_id';
select id as id from public.cities where slug = 'pune' \gset city_

-- P1: approved, will have booking history. P2: draft, never booked. P3: approved, only a pending request.
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, total_rooms, available_rooms, status)
values (:'o_id', 'Kothrud room with booking history', 'single_room', 9000, '1 Lane', 'Kothrud', :'city_id', 'Maharashtra', '411038', '9000000064', 3, 3, 'approved')
returning id \gset p1_
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone)
values (:'o_id', 'Baner draft that was never booked', 'pg', 7000, '2 Lane', 'Baner', :'city_id', 'Maharashtra', '411045', '9000000064')
returning id \gset p2_
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status)
values (:'o_id', 'Aundh room with one open request', 'single_room', 8000, '3 Lane', 'Aundh', :'city_id', 'Maharashtra', '411007', '9000000064', 'approved')
returning id \gset p3_
insert into public.property_photos (property_id, storage_path, is_primary) values
  (:'p1_id', :'o_id' || '/' || :'p1_id' || '/a.jpg', true),
  (:'p2_id', :'o_id' || '/' || :'p2_id' || '/b.jpg', true);

-- T1: completed stay on P1 with a paid token and a review, a favorite, and a pending request on P3.
select tests.login(:'t1_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'p1_id', :'t1_id', current_date + 3, 2) returning id \gset bt1_
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'p3_id', :'t1_id', current_date + 3, 2) returning id \gset bt1p_
insert into public.favorites (user_id, property_id) values (:'t1_id', :'p1_id');
select tests.logout();
select tests.login(:'o_id');
update public.bookings set status = 'accepted' where id = :'bt1_id';
update public.bookings set status = 'active' where id = :'bt1_id';
update public.bookings set status = 'completed' where id = :'bt1_id';
select tests.logout();
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id, status, gateway_payment_id, paid_at)
values (:'bt1_id', :'t1_id', :'o_id', 'booking_token', 499, 'paysharp', 'order_del1', 'created', null, null) returning id \gset pay_
update public.payments set status = 'paid', gateway_payment_id = 'pay_del1', paid_at = now() where id = :'pay_id';
select tests.login(:'t1_id');
insert into public.reviews (property_id, booking_id, tenant_id, rating, comment) values (:'p1_id', :'bt1_id', :'t1_id', 5, 'Lovely place');
select tests.logout();
select tests.assert((select rating_count from public.properties where id = :'p1_id') = 1, 'setup: review counted');

-- T2: pending request on P1. X: accepted booking on P1 (blocks both X and the owner).
select tests.login(:'t2_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'p1_id', :'t2_id', current_date + 3, 2) returning id \gset bt2_
select tests.logout();
select tests.login(:'x_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'p1_id', :'x_id', current_date + 3, 2) returning id \gset bx_
select tests.logout();
select tests.login(:'o_id');
update public.bookings set status = 'accepted' where id = :'bx_id';
select tests.logout();

-- Only the server may call it.
select tests.login(:'t1_id');
select tests.expect_error(format('select public.delete_account_data(%L)', :'t1_id'), '42501', 'user calls delete_account_data');
select tests.logout();
select tests.anon();
select tests.expect_error(format('select public.delete_account_data(%L)', :'t1_id'), '42501', 'anon calls delete_account_data');
select tests.logout();

-- Blockers: admins, accepted/active bookings on either side, unknown ids.
select tests.service_role();
select tests.expect_error(format('select public.delete_account_data(%L)', :'adm_id'), '42501', 'admin self-delete');
select tests.expect_error(format('select public.delete_account_data(%L)', :'x_id'), '23514', 'tenant with accepted booking');
select tests.expect_error(format('select public.delete_account_data(%L)', :'o_id'), '23514', 'owner with accepted booking');
select tests.expect_error(format('select public.delete_account_data(%L)', gen_random_uuid()), 'P0002', 'unknown account');
select tests.logout();
select tests.assert((select deleted_at is null and is_active from public.profiles where id = :'o_id'), 'blocked delete changed nothing');

-- Tenant deletion.
select tests.service_role();
select tests.assert(public.delete_account_data(:'t1_id') = array[]::text[], 'tenant has no photos');
select tests.logout();

select tests.assert(
  (select first_name = 'Deleted' and last_name = 'user' and phone is null and email is null and not is_active and deleted_at is not null
     from public.profiles where id = :'t1_id'),
  'tenant profile anonymised');
select tests.assert((select count(*) from public.reviews where tenant_id = :'t1_id') = 0, 'tenant reviews deleted');
select tests.assert((select rating_count = 0 and rating_avg = 0 from public.properties where id = :'p1_id'), 'rating recomputed');
select tests.assert((select count(*) from public.favorites where user_id = :'t1_id') = 0, 'tenant favorites deleted');
select tests.assert((select count(*) from public.notifications where user_id = :'t1_id') = 0, 'tenant notifications deleted');
select tests.assert((select status = 'cancelled' and cancel_reason = 'The tenant closed their account' from public.bookings where id = :'bt1p_id'), 'pending request cancelled');
select tests.assert(exists (select 1 from public.notifications where user_id = :'o_id' and type = 'booking_cancelled' and body like '%closed their account%'), 'owner told about the cancelled request');
select tests.assert((select status from public.bookings where id = :'bt1_id') = 'completed', 'completed booking kept');
select tests.assert((select status from public.payments where id = :'pay_id') = 'paid', 'payment kept');
select tests.assert((select count(*) from public.audit_log where action = 'user.delete_account' and entity_id = :'t1_id') = 1, 'audit row written');

-- Retrying is harmless.
select tests.service_role();
select tests.assert(public.delete_account_data(:'t1_id') = array[]::text[], 'second call is a no-op');
select tests.logout();
select tests.assert((select count(*) from public.audit_log where action = 'user.delete_account' and entity_id = :'t1_id') = 1, 'no second audit row');

-- The owner sees no contact details for the deleted tenant.
select tests.login(:'o_id');
select tests.assert(
  (select full_name = 'Deleted user' and phone is null and email is null
     from public.get_booking_contacts(:'bt1_id') where party = 'tenant'),
  'deleted tenant has no contact details');
select tests.logout();

-- Supabase Auth's soft delete writes a hashed email; the profile copy stays empty.
update auth.users set email = 'hashed-value', deleted_at = now() where id = :'t1_id';
select tests.assert((select email is null from public.profiles where id = :'t1_id'), 'soft-delete email hash not copied');

-- Owner deletion once the accepted booking is cancelled.
select tests.login(:'o_id');
update public.bookings set status = 'cancelled' where id = :'bx_id';
select tests.logout();

select tests.service_role();
select public.delete_account_data(:'o_id') as paths \gset owner_
select tests.logout();
-- Compare as sets: the ids are random, so the sorted order of the paths is too.
select tests.assert(
  cardinality(:'owner_paths'::text[]) = 2
    and :'owner_paths'::text[] @> array[:'o_id' || '/' || :'p1_id' || '/a.jpg', :'o_id' || '/' || :'p2_id' || '/b.jpg'],
  'photo paths returned for Storage');
select tests.assert(not exists (select 1 from public.properties where id = :'p2_id'), 'never-booked listing deleted');
select tests.assert((select status from public.properties where id = :'p1_id') = 'inactive', 'booked listing hidden');
select tests.assert((select status from public.properties where id = :'p3_id') = 'inactive', 'listing with old requests hidden');
select tests.assert((select count(*) from public.property_photos ph join public.properties p on p.id = ph.property_id where p.owner_id = :'o_id') = 0, 'photo rows removed');
select tests.assert(not exists (select 1 from public.owner_profiles where user_id = :'o_id'), 'owner details removed');
select tests.assert((select status = 'rejected' and owner_note = 'The owner closed their account.' from public.bookings where id = :'bt2_id'), 'incoming request declined');
select tests.assert(exists (select 1 from public.notifications where user_id = :'t2_id' and type = 'booking_rejected'), 'tenant told about the declined request');
select tests.assert((select first_name = 'Deleted' and deleted_at is not null from public.profiles where id = :'o_id'), 'owner profile anonymised');

-- Admins see no owner phone (not even the listing's) and cannot reactivate the account.
select tests.login(:'adm_id');
select tests.assert(
  (select phone is null and email is null from public.get_booking_contacts(:'bt1_id') where party = 'owner'),
  'deleted owner has no contact details');
select tests.expect_error(format('select public.set_user_active(%L, true)', :'o_id'), '42501', 'reactivate deleted account');
select tests.logout();

-- Public search no longer shows the owner's listings.
select tests.anon();
select tests.assert((select count(*) from public.properties where owner_id = :'o_id') = 0, 'listings hidden from the public');
select tests.logout();

rollback;
