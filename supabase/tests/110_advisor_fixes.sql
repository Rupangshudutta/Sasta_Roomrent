-- Advisor fixes (0021): no SECURITY DEFINER views in the API schema while the public
-- views keep working, the photo bucket cannot be listed, a page view leaves updated_at
-- alone, and every foreign key has a covering index.
begin;

-- No public view runs with its owner's rights; the privileged parts live in `private`.
select tests.assert(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v'
     and not (lower(coalesce(c.reloptions::text, '{}'))::text[]
              && array['security_invoker=on', 'security_invoker=true', 'security_invoker=1', 'security_invoker=yes'])
), 'every public view is security_invoker');
select tests.assert(not has_schema_privilege('anon', 'private', 'create')
                and not has_schema_privilege('authenticated', 'private', 'create'), 'api roles cannot create objects in private');

select tests.create_user('adv-o@test.local', '{"role":"owner","first_name":"Asha","last_name":"Rao","phone":"9000000051"}') as id \gset o_
select tests.create_user('adv-t@test.local', '{"first_name":"Tanvi","last_name":"Shah","phone":"9000000052"}') as id \gset t_
select tests.create_user('adv-x@test.local', '{"first_name":"Xen"}') as id \gset x_
select id as id from public.cities where slug = 'pune' \gset city_

insert into public.properties (owner_id, title, property_type, rent_amount, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Baner room for advisor test', 'single_room', 9000, '1 Lane', 'Baner', :'city_id', 'Maharashtra', '411045', '9000000051', 'approved', now())
returning id \gset p_

select tests.login(:'t_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'p_id', :'t_id', current_date + 3, 2) returning id \gset b_
select tests.logout();
select tests.login(:'o_id');
update public.bookings set status = 'accepted' where id = :'b_id';
update public.bookings set status = 'active' where id = :'b_id';
select tests.logout();
select tests.login(:'t_id');
insert into public.reviews (property_id, booking_id, tenant_id, rating, comment) values (:'p_id', :'b_id', :'t_id', 5, 'Lovely and quiet') returning id \gset r_
select tests.logout();

-- Reviews: visitors and other users see a visible review with the reviewer's display name
-- (this is what the dashboard's security_invoker switch on public_reviews broke).
select tests.anon();
select tests.assert((select reviewer_first_name = 'Tanvi' and reviewer_last_initial = 'S' from public.public_reviews where id = :'r_id'), 'anon sees the review with the reviewer name');
select tests.assert((select count(*) from public.owner_public_profiles where id = :'o_id') = 1, 'anon sees the owner card');
select tests.expect_error('select email from public.owner_public_profiles', '42703', 'owner card has no email column');
select tests.logout();

select tests.login(:'x_id');
select tests.assert((select count(*) from public.public_reviews where id = :'r_id') = 1, 'another user sees the review');
select tests.assert((select count(*) from public.booking_party_names where booking_id = :'b_id') = 0, 'non-party still sees no names');
select tests.logout();

update public.reviews set is_visible = false where id = :'r_id';
select tests.anon();
select tests.assert((select count(*) from public.public_reviews where id = :'r_id') = 0, 'hidden review is not public');
select tests.logout();

-- Storage: public URLs need no SELECT policy; only an owner may list (and so delete) their files.
insert into storage.objects (bucket_id, name) values ('property-photos', :'o_id' || '/' || :'p_id' || '/cover.jpg');
select tests.anon();
select tests.assert((select count(*) from storage.objects where bucket_id = 'property-photos') = 0, 'anon cannot list the photo bucket');
select tests.logout();
select tests.login(:'x_id');
select tests.assert((select count(*) from storage.objects where bucket_id = 'property-photos') = 0, 'other users cannot list the photo bucket');
select tests.logout();
select tests.login(:'o_id');
select tests.assert((select count(*) from storage.objects where bucket_id = 'property-photos') = 1, 'owner sees their own photos');
select tests.logout();

-- Rate-limit counters are reachable only through consume_rate_limit().
select tests.assert(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rate_limits'), 'rate_limits has an explicit policy');
select tests.login(:'x_id');
select tests.expect_error('select * from public.rate_limits', '42501', 'users cannot read rate-limit counters');
select tests.logout();

-- Supabase's auto-RLS event-trigger function (production only) is not an API endpoint.
select tests.assert(case when to_regprocedure('public.rls_auto_enable()') is null then true
                         else not has_function_privilege('anon', to_regprocedure('public.rls_auto_enable()'), 'execute') end,
                    'rls_auto_enable is not executable by anon');

-- updated_at tracks edits, not page views or rating recomputes.
update public.properties set updated_at = '2000-01-01T00:00:00Z' where id = :'p_id';
select tests.assert((select updated_at = '2000-01-01T00:00:00Z' from public.properties where id = :'p_id'), 'baseline set');
select tests.service_role();
select public.increment_property_view(:'p_id');
select tests.logout();
select tests.assert((select views_count = 1 and updated_at = '2000-01-01T00:00:00Z' from public.properties where id = :'p_id'), 'a page view does not move updated_at');
update public.properties set title = 'Baner room for advisor test, edited' where id = :'p_id';
select tests.assert((select updated_at > '2000-01-01T00:00:00Z' from public.properties where id = :'p_id'), 'a real edit moves updated_at');

-- Every foreign key in public has an index whose leading columns are the key (the
-- Performance Advisor's rule), and the two useless indexes are gone.
select tests.assert(not exists (
  select 1 from pg_constraint ct
   where ct.contype = 'f' and ct.connamespace = 'public'::regnamespace
     and not exists (
       select 1 from pg_index i
        where i.indrelid = ct.conrelid and i.indisvalid
          and (string_to_array(i.indkey::text, ' ')::smallint[])[1:array_length(ct.conkey, 1)] = ct.conkey)
), 'every foreign key has a covering index');
select tests.assert(to_regclass('public.localities_city_idx') is null and to_regclass('public.profiles_email_idx') is null, 'redundant indexes dropped');

rollback;
