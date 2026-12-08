-- 0025: search results page in one round trip.
--
-- Why: the search page called search_properties() for the ordered ids and the total, then ran
-- a second query to hydrate the cards. Every round trip from the Worker to the database costs
-- 0.3-0.45 s today (Tokyo), so the second wave was pure waiting. search_listing_cards() returns
-- the same page as {"total": n, "items": [...]} in the order search_properties() decided
-- (WITH ORDINALITY keeps it), so filtering and ranking still live in one place.
--
-- SECURITY INVOKER: RLS applies exactly as for the two queries it replaces.
-- Item shape = ListingCard / listingCardSelect in features/listings/queries.ts;
-- supabase/tests/130_search_listing_cards.sql keeps the keys and the order in sync.

create or replace function public.search_listing_cards(
  p_q text default null,
  p_city text default null,
  p_types public.property_type[] default null,
  p_min_rent numeric default null,
  p_max_rent numeric default null,
  p_furnishing public.furnishing[] default null,
  p_gender public.gender_preference default null,
  p_amenities text[] default null,
  p_min_rating numeric default null,
  p_sort text default 'relevance',
  p_limit integer default 12,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', coalesce(max(h.total_count), 0),
    'items', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'title', p.title,
          'property_type', p.property_type,
          'rent_amount', p.rent_amount,
          'locality', p.locality,
          'rating_avg', p.rating_avg,
          'rating_count', p.rating_count,
          'furnishing', p.furnishing,
          'gender_preference', p.gender_preference,
          'is_featured', p.is_featured,
          'is_demo', p.is_demo,
          'city', (select jsonb_build_object('name', c.name, 'slug', c.slug)
                     from public.cities c where c.id = p.city_id),
          'photos', coalesce((
            select jsonb_agg(
                     jsonb_build_object('storage_path', ph.storage_path, 'is_primary', ph.is_primary,
                                        'sort_order', ph.sort_order)
                     order by ph.sort_order, ph.id)
              from public.property_photos ph
             where ph.property_id = p.id), '[]'::jsonb),
          'amenities', coalesce((
            select jsonb_agg(
                     jsonb_build_object('amenity',
                       case when a.id is null then null
                            else jsonb_build_object('slug', a.slug, 'label', a.label, 'icon', a.icon) end)
                     order by a.sort_order nulls last, pa.amenity_id)
              from public.property_amenities pa
              left join public.amenities a on a.id = pa.amenity_id
             where pa.property_id = p.id), '[]'::jsonb)
        )
        order by h.ord
      ),
      '[]'::jsonb
    )
  )
  from public.search_properties(
         p_q, p_city, p_types, p_min_rent, p_max_rent, p_furnishing, p_gender, p_amenities,
         p_min_rating, p_sort, p_limit, p_offset
       ) with ordinality as h(property_id, total_count, ord)
  join public.properties p on p.id = h.property_id;
$$;

revoke all on function public.search_listing_cards(
  text, text, public.property_type[], numeric, numeric, public.furnishing[],
  public.gender_preference, text[], numeric, text, integer, integer
) from public;
grant execute on function public.search_listing_cards(
  text, text, public.property_type[], numeric, numeric, public.furnishing[],
  public.gender_preference, text[], numeric, text, integer, integer
) to anon, authenticated, service_role;
