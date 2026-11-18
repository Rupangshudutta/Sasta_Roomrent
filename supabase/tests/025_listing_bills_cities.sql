-- Structured bills/house rules, owner-requested cities, proper-case names (0020).
begin;

select tests.create_user('bt@test.local', '{"first_name":"Tenant"}') as id \gset tenant_
select tests.create_user('bo@test.local', '{"role":"owner","first_name":"Owner"}') as id \gset owner_
select tests.create_user('ba@test.local', '{"first_name":"Admin"}') as id \gset admin_
update public.profiles set role = 'admin' where id = :'admin_id';
select id as id from public.cities where slug = 'bangalore' \gset city_

-- request_city: owners only, returns existing cities case-insensitively, adds new ones hidden
select tests.login(:'tenant_id');
select tests.expect_error('select public.request_city(''Mysuru'', ''Karnataka'')', '42501', 'tenant cannot add a city');
select tests.logout();

select tests.login(:'owner_id');
select tests.assert(public.request_city('  bangalore ', 'Karnataka') = :city_id, 'existing city matched in any case');
select tests.expect_error('select public.request_city(''<script>'', ''Karnataka'')', '22023', 'invalid city name rejected');
select public.request_city('mysuru', 'karnataka') as id \gset newcity_
select tests.assert((select name = 'Mysuru' and state = 'Karnataka' and not is_active from public.cities where id = :newcity_id), 'new city stored proper-case and hidden');
select tests.assert(public.request_city('MYSURU', 'Karnataka') = :newcity_id, 'second request reuses the city');
update public.cities set is_active = true where id = :newcity_id; -- RLS: admin-only write, 0 rows
select tests.assert((select not is_active from public.cities where id = :newcity_id), 'city still hidden after owner update attempt');

-- bills and rules constraints
select tests.expect_error(format($q$
  insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, included_bills)
  values (%L, 'Room with unknown bill type', 'pg', 8000, '12 MG Road', 'Koramangala', %s, 'Karnataka', '560034', '9876543210', '{netflix}')
$q$, :'owner_id', :'city_id'), '23514', 'unknown bill rejected');
select tests.expect_error(format($q$
  insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, guest_policy)
  values (%L, 'Room with guests until nothing', 'pg', 8000, '12 MG Road', 'Koramangala', %s, 'Karnataka', '560034', '9876543210', 'until')
$q$, :'owner_id', :'city_id'), '23514', 'guests until needs a time');

insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone,
  electricity_billing, electricity_rate, included_bills, smoking_allowed, gate_closing_time, guest_policy, guests_until, status)
values (:'owner_id', 'Quiet room near Mysuru Palace', 'single_room', 7000, '4 Palace Road', 'Chamrajpura', :newcity_id, 'Karnataka', '570001', '9876543210',
  'metered', 9, '{water,wifi}', false, '22:30', 'until', '21:00', 'pending')
returning id \gset prop_
select tests.logout();

-- approving the listing activates its city
select tests.login(:'admin_id');
select public.approve_listing(:'prop_id');
select tests.assert((select is_active from public.cities where id = :newcity_id), 'approval activates the city');
select tests.logout();

-- editing a structured rule on a live listing sends it back to review
select tests.login(:'owner_id');
update public.properties set smoking_allowed = true where id = :'prop_id';
select tests.assert((select status from public.properties where id = :'prop_id') = 'pending', 'rule edit re-enters review');
select tests.logout();

rollback;
