-- 0040: Google Maps location on a listing (issue #64).
begin;

select tests.create_user('map-o@test.local', '{"role":"owner","first_name":"Mona","phone":"9000000261"}') as id \gset o_
select id as id from public.cities where slug = 'pune' \gset city_
select tests.login(:'o_id');
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status, map_url)
values (:'o_id', 'Map pin room near Baner', 'single_room', 8000, '1 Test Lane', 'Baner', :'city_id', 'Maharashtra', '411045', '9000000261', 'draft', 'https://maps.app.goo.gl/AbCdEf123')
returning id \gset p_

-- Accepted Google Maps links.
update public.properties set map_url = 'https://www.google.com/maps/place/Baner,+Pune/@18.559,73.786,15z' where id = :'p_id';
update public.properties set map_url = 'https://google.co.in/maps?q=18.559,73.786' where id = :'p_id';
update public.properties set map_url = 'https://maps.google.com/?q=18.559,73.786' where id = :'p_id';
update public.properties set map_url = 'https://goo.gl/maps/xyz789' where id = :'p_id';
update public.properties set map_url = null where id = :'p_id';

-- Anything else is refused, so a listing never links to another site.
select tests.expect_error(format($q$update public.properties set map_url = 'https://evil.example/maps' where id = %L$q$, :'p_id'), '23514', 'other site');
select tests.expect_error(format($q$update public.properties set map_url = 'http://maps.app.goo.gl/AbC' where id = %L$q$, :'p_id'), '23514', 'plain http');
select tests.expect_error(format($q$update public.properties set map_url = 'javascript:alert(1)' where id = %L$q$, :'p_id'), '23514', 'javascript link');
select tests.expect_error(format($q$update public.properties set map_url = 'https://maps.app.goo.gl.evil.example/x' where id = %L$q$, :'p_id'), '23514', 'look-alike host');
select tests.expect_error(format($q$update public.properties set map_url = 'https://maps.app.goo.gl/a b' where id = %L$q$, :'p_id'), '23514', 'space in link');
select tests.expect_error(format($q$update public.properties set latitude = 18.5 where id = %L$q$, :'p_id'), '23514', 'latitude without longitude');
update public.properties set latitude = 18.559, longitude = 73.786 where id = :'p_id';
select tests.logout();

-- Moving the pin of an approved listing sends it back to review, like an address change.
update public.properties set status = 'approved' where id = :'p_id';
select tests.login(:'o_id');
update public.properties set map_url = 'https://maps.app.goo.gl/NewPlace42' where id = :'p_id';
select tests.logout();
select tests.assert((select status = 'pending' from public.properties where id = :'p_id'), 'new map link: back to review');
update public.properties set status = 'approved' where id = :'p_id';
select tests.login(:'o_id');
update public.properties set latitude = 18.6, longitude = 73.8 where id = :'p_id';
select tests.logout();
select tests.assert((select status = 'pending' from public.properties where id = :'p_id'), 'moved pin: back to review');

rollback;
