-- 0021: Supabase Advisor fixes, phase 1 (see docs/db-latency-advisor-plan.md).
--
-- Why: the Security Advisor reported two ERRORs ("Security Definer View" on
-- owner_public_profiles and booking_party_names) plus warnings, and production had drifted
-- from the migrations: public_reviews was switched to security_invoker in the dashboard,
-- which made its join to profiles run under profiles RLS (own row / admin only), so
-- visitors and other users would get zero reviews.
--
-- The three views exist to show a few profile columns that profiles RLS hides. That
-- privileged read now lives in views in a `private` schema, which PostgREST does not
-- expose (only `public` and `graphql_public` are), and the public views become
-- security_invoker views over them with the same names and columns, so the app is
-- unchanged. Views (not SECURITY DEFINER functions) keep filters such as
-- `where id = $1` pushed down to the base tables' indexes.

-- ---------------------------------------------------------------------------
-- 1. Non-exposed schema for privileged building blocks
-- ---------------------------------------------------------------------------
create schema if not exists private;
comment on schema private is
  'Not exposed through the Data API. Privileged views and helpers that public security_invoker views and RLS policies build on.';
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Owner identity shown on public listings: name, avatar, member since.
-- security_invoker=false: reads profiles with the view owner's rights; the column list
-- and the WHERE clause are the access control (no phone, no email).
-- ---------------------------------------------------------------------------
create view private.owner_public_profiles with (security_invoker = false) as
  select p.id, p.first_name, p.last_name, p.avatar_url, p.created_at as member_since
    from public.profiles p
   where p.role = 'owner' and p.is_active;
revoke all on private.owner_public_profiles from public;
grant select on private.owner_public_profiles to anon, authenticated, service_role;

create or replace view public.owner_public_profiles with (security_invoker = on) as
  select o.id, o.first_name, o.last_name, o.avatar_url, o.member_since
    from private.owner_public_profiles o;

-- ---------------------------------------------------------------------------
-- 3. Display names of both parties of a booking, for the parties and admins only.
-- The WHERE clause is the access control, evaluated for the querying user.
-- ---------------------------------------------------------------------------
create view private.booking_party_names with (security_invoker = false) as
  select
    b.id as booking_id,
    t.first_name as tenant_first_name,
    t.last_name as tenant_last_name,
    o.first_name as owner_first_name,
    o.last_name as owner_last_name
  from public.bookings b
  join public.profiles t on t.id = b.tenant_id
  join public.profiles o on o.id = b.owner_id
  where (select auth.uid()) in (b.tenant_id, b.owner_id) or (select public.is_admin());
revoke all on private.booking_party_names from public;
grant select on private.booking_party_names to authenticated, service_role;

create or replace view public.booking_party_names with (security_invoker = on) as
  select n.booking_id, n.tenant_first_name, n.tenant_last_name, n.owner_first_name, n.owner_last_name
    from private.booking_party_names n;

-- ---------------------------------------------------------------------------
-- 4. Visible reviews with the reviewer's first name and last initial (restores the
-- behaviour of 0013 that the dashboard change broke).
-- ---------------------------------------------------------------------------
create view private.public_reviews with (security_invoker = false) as
  select
    r.id,
    r.property_id,
    r.rating,
    r.title,
    r.comment,
    r.created_at,
    p.first_name as reviewer_first_name,
    left(p.last_name, 1) as reviewer_last_initial
  from public.reviews r
  join public.profiles p on p.id = r.tenant_id
  where r.is_visible;
revoke all on private.public_reviews from public;
grant select on private.public_reviews to anon, authenticated, service_role;

create or replace view public.public_reviews with (security_invoker = on) as
  select v.id, v.property_id, v.rating, v.title, v.comment, v.created_at,
         v.reviewer_first_name, v.reviewer_last_initial
    from private.public_reviews v;

-- ---------------------------------------------------------------------------
-- 5. Storage: stop anyone from listing every object in the public bucket.
-- Public object URLs never consult storage.objects RLS, so photos keep loading. Owners
-- still need SELECT on their own folder because Storage requires it to delete files.
-- ---------------------------------------------------------------------------
drop policy if exists "property-photos: public read" on storage.objects;
create policy "property-photos: owner read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'property-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ---------------------------------------------------------------------------
-- 6. rls_auto_enable() is Supabase's event-trigger function behind "automatically enable
-- RLS on new tables" (created by the dashboard, so absent locally and in CI). Event
-- triggers do not need EXECUTE, so it should not be callable through /rest/v1/rpc.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 7. rate_limits is only touched by consume_rate_limit() (SECURITY DEFINER). Say so with
-- an explicit deny policy instead of "RLS on, no policy".
-- ---------------------------------------------------------------------------
create policy "rate_limits: no direct access" on public.rate_limits
  as restrictive for all to anon, authenticated
  using (false) with check (false);

-- ---------------------------------------------------------------------------
-- 8. A page view (views_count) or a rating recompute is not an edit of the listing, so it
-- must not move updated_at, which feeds the sitemap's lastModified. Compared in the
-- function rather than a trigger WHEN clause because Postgres forbids whole-row NEW in
-- the WHEN of a BEFORE trigger on a table with generated columns; search_tsv is excluded
-- for the same reason (it is not computed yet when BEFORE triggers run).
-- ---------------------------------------------------------------------------
create or replace function public.properties_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ignored constant text[] := array['views_count', 'rating_avg', 'rating_count', 'updated_at', 'search_tsv'];
begin
  if (to_jsonb(new) - ignored) is distinct from (to_jsonb(old) - ignored) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.properties_touch_updated_at() from public, anon, authenticated;

drop trigger properties_set_updated_at on public.properties;
create trigger properties_set_updated_at before update on public.properties
  for each row execute function public.properties_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 9. Indexes. Cover the foreign keys the Performance Advisor reported (used by ON DELETE
-- checks and owner/admin lookups), and drop two indexes that can never help:
-- localities_city_idx duplicates the leading column of unique (city_id, slug), and a
-- btree on profiles.email cannot serve the admin search's `email ilike '%q%'`.
-- ---------------------------------------------------------------------------
create index if not exists audit_log_actor_idx on public.audit_log (actor_id);
create index if not exists contact_messages_handled_by_idx on public.contact_messages (handled_by);
create index if not exists payments_payee_idx on public.payments (payee_id, created_at desc);
create index if not exists properties_approved_by_idx on public.properties (approved_by);
create index if not exists property_amenities_amenity_idx on public.property_amenities (amenity_id);
create index if not exists reviews_booking_idx on public.reviews (booking_id);

drop index if exists public.localities_city_idx;
drop index if exists public.profiles_email_idx;
