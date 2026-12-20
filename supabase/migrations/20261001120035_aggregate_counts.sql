-- 0035: counts and money totals computed in Postgres (issue #44).
--
-- The Data API returns at most 1,000 rows per request (max_rows). The admin overview, the
-- admin payment totals and the booking tabs used to load every row and count in JavaScript,
-- so past 1,000 rows they silently showed the count of the first 1,000 only. These functions
-- return a handful of grouped rows instead.
--
-- All three are SECURITY INVOKER: the caller's RLS policies still decide which rows are
-- counted (admins read everything, a user reads their own bookings). The admin check only
-- turns "you would see nothing" into a clear 42501 error. Additive only: the code live before
-- this migration does not call them.

-- Users by role, blocked users, listings by status and bookings by status, for /admin.
create or replace function public.admin_overview_counts()
returns table (metric text, bucket text, n bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query
    select 'user_role'::text, p.role::text, count(*) from public.profiles p group by p.role
    union all
    select 'user_blocked'::text, 'blocked'::text, count(*) from public.profiles p where not p.is_active
    union all
    select 'listing_status'::text, pr.status::text, count(*) from public.properties pr group by pr.status
    union all
    select 'booking_status'::text, b.status::text, count(*) from public.bookings b group by b.status;
end;
$$;

-- Sum of payment amounts per status, for /admin/payments.
create or replace function public.admin_payment_totals()
returns table (status public.payment_status, amount numeric)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query
    select p.status, coalesce(sum(p.amount), 0)::numeric from public.payments p group by p.status;
end;
$$;

-- The signed-in user's bookings per status, as the owner or as the room seeker (tenant).
-- Two branches so each uses its own index (bookings.owner_id / bookings.tenant_id).
create or replace function public.my_booking_counts(p_party text)
returns table (status public.booking_status, n bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if p_party = 'owner' then
    return query
      select b.status, count(*) from public.bookings b
       where b.owner_id = (select auth.uid()) group by b.status;
  elsif p_party = 'tenant' then
    return query
      select b.status, count(*) from public.bookings b
       where b.tenant_id = (select auth.uid()) group by b.status;
  else
    raise exception 'party must be owner or tenant' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.admin_overview_counts() from public, anon;
revoke all on function public.admin_payment_totals() from public, anon;
revoke all on function public.my_booking_counts(text) from public, anon;
grant execute on function public.admin_overview_counts() to authenticated;
grant execute on function public.admin_payment_totals() to authenticated;
grant execute on function public.my_booking_counts(text) to authenticated;
