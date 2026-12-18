-- Photo fingerprints (0027): the same photo cannot be added twice to one listing, other
-- listings may reuse it, owners cannot rewrite a fingerprint, and only admins can list
-- photos that appear in other listings.
begin;

select tests.create_user('ph-o@test.local', '{"role":"owner","first_name":"Owner"}') as id \gset o_
select tests.create_user('ph-o2@test.local', '{"role":"owner","first_name":"Copycat"}') as id \gset c_
select tests.create_user('ph-a@test.local', '{"first_name":"Admin"}') as id \gset a_
update public.profiles set role = 'admin' where id = :'a_id';
select id as id from public.cities where slug = 'bangalore' \gset city_

-- Three hashes: base, base with 2 bits flipped (same photo, re-compressed), and one 32 bits away.
\set base   '0f0f0f0f33cc55aa'
\set near   '0f0f0f0f33cc55a9'
\set far    'f0f0f0f033cc55aa'

select tests.login(:'o_id');
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone)
values (:'o_id', 'Fingerprint test PG one', 'pg', 9000, '1 MG Road', 'Koramangala', :'city_id', 'Karnataka', '560034', '9876543210')
returning id \gset p1_
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone)
values (:'o_id', 'Fingerprint test PG two', 'pg', 9000, '2 MG Road', 'Koramangala', :'city_id', 'Karnataka', '560034', '9876543210')
returning id \gset p2_

insert into public.property_photos (property_id, storage_path, phash)
values (:'p1_id', :'o_id' || '/' || :'p1_id' || '/a.jpg', :'base');
select tests.assert(private.phash_distance('0f0f0f0f33cc55aa', 'f0f0f0f033cc55aa') = 32
                and private.phash_distance('0000000000000000', 'ffffffffffffffff') = 64,
                    'phash_distance counts differing bits');
select tests.expect_error(format('insert into public.property_photos (property_id, storage_path, phash) values (%L, %L, %L)',
  :'p1_id', :'o_id' || '/' || :'p1_id' || '/bad.jpg', 'NOT-A-HASH'), '23514', 'malformed fingerprint rejected');

select tests.expect_error(format('insert into public.property_photos (property_id, storage_path, phash) values (%L, %L, %L)',
  :'p1_id', :'o_id' || '/' || :'p1_id' || '/b.jpg', :'base'), '23514', 'exact duplicate in one listing');
select tests.expect_error(format('insert into public.property_photos (property_id, storage_path, phash) values (%L, %L, %L)',
  :'p1_id', :'o_id' || '/' || :'p1_id' || '/c.jpg', :'near'), '23514', 'near duplicate (2 bits) in one listing');

select set_config('tests.p1', :'p1_id', true);
do $$
begin
  insert into public.property_photos (property_id, storage_path, phash)
  values (current_setting('tests.p1')::uuid, 'dup.jpg', '0f0f0f0f33cc55aa');
  raise exception 'expected the duplicate to be rejected';
exception when check_violation then
  if sqlerrm <> 'this photo is already in this listing' then
    raise exception 'unexpected duplicate message: %', sqlerrm;
  end if;
end;
$$ language plpgsql;

insert into public.property_photos (property_id, storage_path, phash, sort_order)
values (:'p1_id', :'o_id' || '/' || :'p1_id' || '/d.jpg', :'far', 1);
insert into public.property_photos (property_id, storage_path, sort_order)
values (:'p1_id', :'o_id' || '/' || :'p1_id' || '/e.jpg', 2);
insert into public.property_photos (property_id, storage_path, sort_order)
values (:'p1_id', :'o_id' || '/' || :'p1_id' || '/f.jpg', 3);
select tests.assert((select count(*) from public.property_photos where property_id = :'p1_id') = 4,
                    'a different photo and photos without a fingerprint are accepted');

-- The same owner may reuse a photo in another listing.
insert into public.property_photos (property_id, storage_path, phash)
values (:'p2_id', :'o_id' || '/' || :'p2_id' || '/a.jpg', :'base');

-- Owners cannot rewrite a fingerprint after upload (no UPDATE privilege on the column).
select tests.expect_error(format('update public.property_photos set phash = %L where property_id = %L', :'far', :'p2_id'),
  '42501', 'owner rewrites a fingerprint');

-- Admin-only match list; the owner cannot call it.
select tests.expect_error(format('select * from public.listing_photo_matches(%L)', :'p1_id'), '42501', 'owner lists matches');
select tests.logout();

-- Another owner copies the photo (re-compressed: 2 bits off) into their own listing.
select tests.login(:'c_id');
insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone)
values (:'c_id', 'Copied photos listing', 'pg', 5000, '9 Fake Street', 'Koramangala', :'city_id', 'Karnataka', '560034', '9876543211')
returning id \gset p3_
insert into public.property_photos (property_id, storage_path, phash)
values (:'p3_id', :'c_id' || '/' || :'p3_id' || '/a.jpg', :'near');
select tests.assert((select count(*) from public.property_photos where property_id = :'p3_id') = 1,
                    'other listings are not blocked');
select tests.expect_error(format('select * from public.listing_photo_matches(%L)', :'p3_id'), '42501', 'copycat lists matches');
select tests.logout();

select tests.anon();
select tests.expect_error(format('select * from public.listing_photo_matches(%L)', :'p3_id'), '42501', 'anon lists matches');
select tests.logout();

select tests.login(:'a_id');
select tests.assert((select count(*) from public.listing_photo_matches(:'p3_id')) = 2,
                    'admin sees both listings that carry the copied photo');
select tests.assert((select bool_and(not same_owner and distance = 2)
                       from public.listing_photo_matches(:'p3_id')),
                    'matches report another owner and the bit distance');
select tests.assert((select count(*) from public.listing_photo_matches(:'p2_id') where same_owner) = 1
                and (select count(*) from public.listing_photo_matches(:'p2_id') where not same_owner) = 1,
                    'same-owner reuse is labelled apart from another owner''s copy');
select tests.assert((select count(*) from public.listing_photo_matches(:'p3_id') m
                      join public.property_photos ph on ph.id = m.match_photo_id
                     where ph.storage_path like '%/d.jpg') = 0,
                    'a photo 32 bits away is not reported');
select tests.logout();

rollback;
