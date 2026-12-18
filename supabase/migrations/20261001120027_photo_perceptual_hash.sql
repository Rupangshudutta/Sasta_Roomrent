-- 0027: Spot the same photo uploaded twice (issue #26).
--
-- The browser computes a 64-bit perceptual hash (dHash, lib/images/perceptual-hash.ts) of
-- every photo before upload and sends it with the photo row. Resizing and JPEG
-- re-compression barely change a dHash, so the same photo keeps (almost) the same value;
-- different photos differ in about 32 of the 64 bits. It is stored as 16 lowercase hex
-- characters (text keeps the generated TypeScript type a plain string) and compared by
-- Hamming distance: private.phash_distance(a, b) = bit_count of the XOR of the two bit strings.
--
-- 1. Inside one listing, a photo within 4 bits of an existing one is rejected
--    (SAME_PHOTO_MAX_DISTANCE in lib/images/perceptual-hash.ts must match).
-- 2. Across listings nothing is blocked (one owner may use the same photo for rooms in
--    the same building), but admins can list photos that appear elsewhere, within 6 bits,
--    to catch fake listings that copy real photos.
--
-- The hash is reported by the client. Bypassing it only hurts the owner's own listing for
-- rule 1; for rule 2 it is a moderation signal, not proof.

alter table public.property_photos
  add column phash text check (phash ~ '^[0-9a-f]{16}$');

comment on column public.property_photos.phash is
  'Perceptual hash (dHash, 16 hex characters) computed in the browser; null for older photos and images that could not be fingerprinted.';

-- Number of differing bits between two hashes. Immutable and side-effect free, so it is safe
-- for any role; it lives in `private` so it is not exposed as an API endpoint.
create or replace function private.phash_distance(a text, b text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select bit_count(('x' || a)::bit(64) # ('x' || b)::bit(64))::integer
$$;
revoke all on function private.phash_distance(text, text) from public;
grant execute on function private.phash_distance(text, text) to authenticated, service_role;

-- Exact-match backstop for rule 1, and the lookup index for rule 2.
create unique index property_photos_property_phash_idx
  on public.property_photos (property_id, phash) where phash is not null;
create index property_photos_phash_idx
  on public.property_photos (phash) where phash is not null;

-- Rule 1. Runs as the caller, so it only sees what RLS shows them: an owner sees all photos
-- of their own listing, an admin sees every photo. The advisory lock serialises inserts per
-- listing, so two uploads of the same photo at the same moment cannot both pass the check.
create or replace function public.property_photos_reject_near_duplicate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A malformed value is left to the column's check constraint, which runs after this trigger.
  if new.phash is null or new.phash !~ '^[0-9a-f]{16}$' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('property_photos:' || new.property_id::text, 0));
  if exists (
    select 1
      from public.property_photos ph
     where ph.property_id = new.property_id
       and ph.phash is not null
       and private.phash_distance(ph.phash, new.phash) <= 4
  ) then
    raise exception 'this photo is already in this listing' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger property_photos_reject_near_duplicate before insert on public.property_photos
  for each row execute function public.property_photos_reject_near_duplicate();

-- Rule 2. Admin only. One pass over all fingerprinted photos, compared against the (at most
-- 10) photos of the listing under review; fine for the admin review page at launch scale.
-- If the table grows into the millions, switch to multi-index hashing (split the hash into
-- bands and index each band).
create or replace function public.listing_photo_matches(p_property_id uuid)
returns table (
  photo_id uuid,
  match_photo_id uuid,
  match_storage_path text,
  match_property_id uuid,
  match_property_title text,
  match_property_status public.listing_status,
  same_owner boolean,
  distance integer
)
language plpgsql
stable
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query
    with mine as (
      select ph.id, ph.phash, p.owner_id
        from public.property_photos ph
        join public.properties p on p.id = ph.property_id
       where ph.property_id = p_property_id
         and ph.phash is not null
    )
    select mine.id,
           other.id,
           other.storage_path,
           op.id,
           op.title,
           op.status,
           op.owner_id = mine.owner_id,
           private.phash_distance(other.phash, mine.phash) as dist
      from mine
      join public.property_photos other
        on other.property_id <> p_property_id
       and other.phash is not null
       and private.phash_distance(other.phash, mine.phash) <= 6
      join public.properties op on op.id = other.property_id
     order by dist, op.created_at
     limit 50;
end;
$$;

revoke all on function public.listing_photo_matches(uuid) from public, anon, authenticated;
grant execute on function public.listing_photo_matches(uuid) to authenticated, service_role;
