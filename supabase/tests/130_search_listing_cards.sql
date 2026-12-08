-- search_listing_cards (0025): the same page as search_properties, in its order, with the
-- card shape of listingCardSelect (features/listings/queries.ts), under the caller's RLS.
begin;

select tests.create_user('slc@test.local', '{"role":"owner","first_name":"Card","phone":"9000000071"}') as id \gset owner_
select id as id from public.cities where slug = 'bangalore' \gset blr_
select id as id from public.amenities where slug = 'wifi' \gset wifi_
select id as id from public.amenities where slug = 'ac' \gset ac_

insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, gender_preference, furnishing, status, approved_at)
values
  (:'owner_id', 'Card test cheap PG', 'pg', 7000, '1 Road', 'Indiranagar', :'blr_id', 'Karnataka', '560038', '9000000071', 'any', 'furnished', 'approved', now() - interval '3 days'),
  (:'owner_id', 'Card test mid room', 'single_room', 12000, '2 Road', 'Indiranagar', :'blr_id', 'Karnataka', '560038', '9000000071', 'any', 'furnished', 'approved', now() - interval '2 days'),
  (:'owner_id', 'Card test pricey flat', 'flat', 21000, '3 Road', 'Indiranagar', :'blr_id', 'Karnataka', '560038', '9000000071', 'any', 'furnished', 'approved', now() - interval '1 day'),
  (:'owner_id', 'Card test pending', 'pg', 5000, '4 Road', 'Indiranagar', :'blr_id', 'Karnataka', '560038', '9000000071', 'any', 'furnished', 'pending', null);

select id as id from public.properties where title = 'Card test cheap PG' \gset cheap_
select id as id from public.properties where title = 'Card test mid room' \gset mid_
select id as id from public.properties where title = 'Card test pricey flat' \gset pricey_
insert into public.property_amenities (property_id, amenity_id) values (:'cheap_id', :'wifi_id'), (:'cheap_id', :'ac_id');
insert into public.property_photos (property_id, storage_path, is_primary, sort_order)
values (:'cheap_id', :'owner_id' || '/' || :'cheap_id' || '/2.jpg', false, 2),
       (:'cheap_id', :'owner_id' || '/' || :'cheap_id' || '/1.jpg', true, 1);

select tests.anon();

-- same ids, same order, same total as the two-step query it replaces
select tests.assert((
  select array_agg(e ->> 'id' order by o)
    from jsonb_array_elements(public.search_listing_cards(p_q => 'Indiranagar', p_sort => 'price_high') -> 'items') with ordinality as t(e, o)
) = (
  select array_agg(property_id::text order by o)
    from public.search_properties(p_q => 'Indiranagar', p_sort => 'price_high') with ordinality as t(property_id, total_count, o)
), 'items follow search_properties order');
select tests.assert((public.search_listing_cards(p_q => 'Indiranagar', p_sort => 'price_low') -> 'items' -> 0 ->> 'id') = :'cheap_id', 'price low first');
select tests.assert((public.search_listing_cards(p_q => 'Indiranagar', p_sort => 'price_high') -> 'items' -> 0 ->> 'id') = :'pricey_id', 'price high first');
select tests.assert((public.search_listing_cards(p_q => 'Indiranagar', p_limit => 1) ->> 'total')::int = 3, 'total is the full match count, pending excluded');
select tests.assert(jsonb_array_length(public.search_listing_cards(p_q => 'Indiranagar', p_limit => 1) -> 'items') = 1, 'page size respected');
select tests.assert(public.search_listing_cards(p_q => 'no-such-place-anywhere') = '{"total": 0, "items": []}'::jsonb, 'empty result shape');

-- card shape = listingCardSelect
select tests.assert((
  select array_agg(k order by k) from jsonb_object_keys(public.search_listing_cards(p_q => 'Indiranagar', p_sort => 'price_low') -> 'items' -> 0) as k
) = array['amenities', 'city', 'furnishing', 'gender_preference', 'id', 'is_demo', 'is_featured', 'locality',
          'photos', 'property_type', 'rating_avg', 'rating_count', 'rent_amount', 'title'],
  'card keys match listingCardSelect');
select tests.assert((
  select c -> 'city' = '{"name": "Bangalore", "slug": "bangalore"}'::jsonb
     and (c ->> 'rent_amount')::numeric = 7000
     and jsonb_array_length(c -> 'photos') = 2
     and c -> 'photos' -> 0 ->> 'storage_path' like '%/1.jpg'
     and (c -> 'photos' -> 0 ->> 'is_primary')::boolean
     and jsonb_array_length(c -> 'amenities') = 2
     and (c -> 'amenities' -> 0 -> 'amenity') ?& array['slug', 'label', 'icon']
    from (select public.search_listing_cards(p_q => 'Indiranagar', p_sort => 'price_low') -> 'items' -> 0 as c) s
), 'card has city, photos ordered by sort_order, and amenities');
select tests.assert((public.search_listing_cards(p_amenities => array['wifi', 'ac']) ->> 'total')::int >= 1, 'amenity filter passes through');

select tests.logout();
rollback;
