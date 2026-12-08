-- 0024: one permissive policy per table, role and action; role helpers move to `private`.
--
-- Why, performance (Advisor "Multiple Permissive Policies", 18 warnings): Postgres evaluates
-- every permissive policy that applies to a role and action and ORs the results. One policy
-- with the same OR'd condition is semantically identical and evaluated once. Most overlaps
-- came from `admin write` / `owner write` policies declared FOR ALL, which silently applied
-- to SELECT as well; they are split into INSERT / UPDATE / DELETE policies here.
-- For permissive policies both the USING and the WITH CHECK expressions are OR'd, so merging
-- "owner may update own" and "admin may update any" into one policy keeps the same rules.
--
-- Why, security (Advisor W6, 4 warnings): is_admin() and current_user_role() were SECURITY
-- DEFINER functions in `public`, so anyone could call them through /rest/v1/rpc. The definer
-- versions now live in the non-exposed `private` schema (0021) and every policy here calls
-- those. The public names stay, as SECURITY INVOKER wrappers, because the trigger functions
-- and audited RPCs of 0002-0020 call them; they reveal only the caller's own role.
--
-- Access is unchanged: the suites 010-110 pass as they are, and 120_rls_consolidation.sql
-- checks the merged policies, the helpers and the Advisor rule itself.

-- ---------------------------------------------------------------------------
-- 1. Role helpers
-- ---------------------------------------------------------------------------
create or replace function private.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.is_active;
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_user_role() = 'admin', false);
$$;

revoke all on function private.current_user_role() from public;
revoke all on function private.is_admin() from public;
grant execute on function private.current_user_role() to anon, authenticated, service_role;
grant execute on function private.is_admin() to anon, authenticated, service_role;

-- Same names and signatures, so existing grants and every caller stay valid.
create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security invoker
set search_path = ''
as $$
  select private.current_user_role();
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.is_admin();
$$;

-- ---------------------------------------------------------------------------
-- 2. profiles, owner_profiles
-- ---------------------------------------------------------------------------
drop policy "profiles: read own" on public.profiles;
drop policy "profiles: admin read all" on public.profiles;
drop policy "profiles: update own" on public.profiles;
drop policy "profiles: admin update" on public.profiles;

create policy "profiles: read own or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "profiles: update own or admin" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

drop policy "owner_profiles: read own" on public.owner_profiles;
drop policy "owner_profiles: admin read all" on public.owner_profiles;
drop policy "owner_profiles: insert own" on public.owner_profiles;
drop policy "owner_profiles: update own" on public.owner_profiles;
drop policy "owner_profiles: admin update" on public.owner_profiles;

create policy "owner_profiles: read own or admin" on public.owner_profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "owner_profiles: insert own" on public.owner_profiles
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.current_user_role()) = 'owner');
create policy "owner_profiles: update own or admin" on public.owner_profiles
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 3. Reference data: public read stays; admin write is split per action
-- ---------------------------------------------------------------------------
drop policy "cities: admin write" on public.cities;
create policy "cities: admin insert" on public.cities
  for insert to authenticated with check ((select private.is_admin()));
create policy "cities: admin update" on public.cities
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "cities: admin delete" on public.cities
  for delete to authenticated using ((select private.is_admin()));

drop policy "localities: admin write" on public.localities;
create policy "localities: admin insert" on public.localities
  for insert to authenticated with check ((select private.is_admin()));
create policy "localities: admin update" on public.localities
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "localities: admin delete" on public.localities
  for delete to authenticated using ((select private.is_admin()));

drop policy "amenities: admin write" on public.amenities;
create policy "amenities: admin insert" on public.amenities
  for insert to authenticated with check ((select private.is_admin()));
create policy "amenities: admin update" on public.amenities
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "amenities: admin delete" on public.amenities
  for delete to authenticated using ((select private.is_admin()));

drop policy "platform_settings: admin update" on public.platform_settings;
create policy "platform_settings: admin update" on public.platform_settings
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 4. Admin-only reads
-- ---------------------------------------------------------------------------
drop policy "audit_log: admin read" on public.audit_log;
create policy "audit_log: admin read" on public.audit_log
  for select to authenticated using ((select private.is_admin()));

drop policy "contact_messages: admin read" on public.contact_messages;
create policy "contact_messages: admin read" on public.contact_messages
  for select to authenticated using ((select private.is_admin()));

drop policy "payment_events: admin read" on public.payment_events;
create policy "payment_events: admin read" on public.payment_events
  for select to authenticated using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 5. properties ("owner delete draft" is unchanged)
-- ---------------------------------------------------------------------------
drop policy "properties: public read approved" on public.properties;
drop policy "properties: owner read own" on public.properties;
drop policy "properties: admin read all" on public.properties;
drop policy "properties: owner insert" on public.properties;
drop policy "properties: owner update own" on public.properties;
drop policy "properties: admin update" on public.properties;

create policy "properties: public read approved" on public.properties
  for select to anon using (status = 'approved');
create policy "properties: read approved, own or admin" on public.properties
  for select to authenticated
  using (status = 'approved' or owner_id = (select auth.uid()) or (select private.is_admin()));
create policy "properties: owner insert" on public.properties
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.current_user_role()) = 'owner');
create policy "properties: update own or admin" on public.properties
  for update to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 6. property_photos: visible with the listing; written by its owner or an admin
-- ---------------------------------------------------------------------------
drop policy "property_photos: read with listing" on public.property_photos;
drop policy "property_photos: owner write" on public.property_photos;
drop policy "property_photos: admin write" on public.property_photos;

create policy "property_photos: public read approved" on public.property_photos
  for select to anon
  using (exists (select 1 from public.properties p where p.id = property_id and p.status = 'approved'));
create policy "property_photos: read with listing" on public.property_photos
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.properties p
                where p.id = property_id
                  and (p.status = 'approved' or p.owner_id = (select auth.uid())))
  );
create policy "property_photos: owner or admin insert" on public.property_photos
  for insert to authenticated
  with check (
    (select private.is_admin())
    or exists (select 1 from public.properties p where p.id = property_id and p.owner_id = (select auth.uid()))
  );
create policy "property_photos: owner or admin update" on public.property_photos
  for update to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.properties p where p.id = property_id and p.owner_id = (select auth.uid()))
  )
  with check (
    (select private.is_admin())
    or exists (select 1 from public.properties p where p.id = property_id and p.owner_id = (select auth.uid()))
  );
create policy "property_photos: owner or admin delete" on public.property_photos
  for delete to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.properties p where p.id = property_id and p.owner_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 7. property_amenities: visible with the listing; the owner replaces them (delete + insert;
--    there is no UPDATE privilege on this table, so no update policy)
-- ---------------------------------------------------------------------------
drop policy "property_amenities: read with listing" on public.property_amenities;
drop policy "property_amenities: owner write" on public.property_amenities;

create policy "property_amenities: public read approved" on public.property_amenities
  for select to anon
  using (exists (select 1 from public.properties p where p.id = property_id and p.status = 'approved'));
create policy "property_amenities: read with listing" on public.property_amenities
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.properties p
                where p.id = property_id
                  and (p.status = 'approved' or p.owner_id = (select auth.uid())))
  );
create policy "property_amenities: owner insert" on public.property_amenities
  for insert to authenticated
  with check (exists (select 1 from public.properties p where p.id = property_id and p.owner_id = (select auth.uid())));
create policy "property_amenities: owner delete" on public.property_amenities
  for delete to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.owner_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- 8. bookings ("tenant insert" is unchanged)
-- ---------------------------------------------------------------------------
drop policy "bookings: tenant read own" on public.bookings;
drop policy "bookings: owner read own listings" on public.bookings;
drop policy "bookings: admin read all" on public.bookings;
drop policy "bookings: parties update" on public.bookings;

create policy "bookings: parties or admin read" on public.bookings
  for select to authenticated
  using (tenant_id = (select auth.uid()) or owner_id = (select auth.uid()) or (select private.is_admin()));
create policy "bookings: parties update" on public.bookings
  for update to authenticated
  using (tenant_id = (select auth.uid()) or owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (tenant_id = (select auth.uid()) or owner_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 9. reviews ("tenant insert" is unchanged)
-- ---------------------------------------------------------------------------
drop policy "reviews: public read visible" on public.reviews;
drop policy "reviews: author read own" on public.reviews;
drop policy "reviews: admin read all" on public.reviews;
drop policy "reviews: author update" on public.reviews;
drop policy "reviews: admin update" on public.reviews;
drop policy "reviews: author delete" on public.reviews;

create policy "reviews: public read visible" on public.reviews
  for select to anon using (is_visible);
create policy "reviews: read visible, own or admin" on public.reviews
  for select to authenticated
  using (is_visible or tenant_id = (select auth.uid()) or (select private.is_admin()));
create policy "reviews: author or admin update" on public.reviews
  for update to authenticated
  using (tenant_id = (select auth.uid()) or (select private.is_admin()))
  with check (tenant_id = (select auth.uid()) or (select private.is_admin()));
create policy "reviews: author or admin delete" on public.reviews
  for delete to authenticated
  using (tenant_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 10. payments
-- ---------------------------------------------------------------------------
drop policy "payments: payer read own" on public.payments;
drop policy "payments: payee read own" on public.payments;
drop policy "payments: admin read all" on public.payments;

create policy "payments: parties or admin read" on public.payments
  for select to authenticated
  using (payer_id = (select auth.uid()) or payee_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 11. The booking-names view of 0021 uses the private helper directly.
-- ---------------------------------------------------------------------------
create or replace view private.booking_party_names with (security_invoker = false) as
  select
    b.id as booking_id,
    t.first_name as tenant_first_name,
    t.last_name as tenant_last_name,
    o.first_name as owner_first_name,
    o.last_name as owner_last_name
  from public.bookings b
  join public.profiles t on t.id = b.tenant_id
  join public.profiles o on o.id = b.owner_id
  where (select auth.uid()) in (b.tenant_id, b.owner_id) or (select private.is_admin());
