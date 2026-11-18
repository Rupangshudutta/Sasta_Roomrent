-- 0020: structured bills and house rules on listings, owner-requested cities,
-- and proper-case names.
-- Why: owners could only describe electricity, other bills and house rules in one
-- free-text box, so tenants could not compare listings or filter on them; and an
-- owner in a city we had not seeded could not list at all.
--
-- All changes are additive. Existing listings get defaults that match the old
-- behaviour (bills unspecified = included, no rules set) and keep their free-text
-- house_rules, which the form now labels "Other rules".

-- ---------------------------------------------------------------------------
-- 1. Bills and house rules columns
-- ---------------------------------------------------------------------------
alter table public.properties
  add column electricity_billing text not null default 'included'
    check (electricity_billing in ('included', 'metered')),
  add column electricity_rate numeric(6, 2)
    check (electricity_rate is null or electricity_rate between 0 and 100),
  add column included_bills text[] not null default '{}'
    check (included_bills <@ array['water', 'wifi', 'cooking_gas', 'housekeeping', 'food']::text[]),
  add column smoking_allowed boolean not null default false,
  add column drinking_allowed boolean not null default false,
  add column gate_closing_time time,
  add column guest_policy text not null default 'anytime'
    check (guest_policy in ('anytime', 'until', 'not_allowed')),
  add column guests_until time,
  add constraint properties_electricity_rate_metered_check
    check (electricity_billing = 'metered' or electricity_rate is null),
  add constraint properties_guest_policy_time_check
    check ((guest_policy = 'until') = (guests_until is not null));

comment on column public.properties.gate_closing_time is 'Null means no curfew.';
comment on column public.properties.house_rules is 'Free-text rules beyond the structured ones ("Other rules").';

grant update (
  electricity_billing, electricity_rate, included_bills, smoking_allowed, drinking_allowed,
  gate_closing_time, guest_policy, guests_until
) on public.properties to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Lifecycle: the new columns are material, so editing them on a live listing
-- sends it back to review like any other tenant-facing detail. Same function as
-- 0005 with the new columns added to material_change.
-- ---------------------------------------------------------------------------
create or replace function public.properties_enforce_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  privileged boolean := public.is_privileged_session() or public.is_admin();
  material_change boolean;
begin
  if tg_op = 'INSERT' then
    if not privileged then
      if new.owner_id is distinct from auth.uid() then
        raise exception 'owner_id must be the current user' using errcode = '42501';
      end if;
      if new.status not in ('draft', 'pending') then
        raise exception 'new listings start as draft or pending' using errcode = '42501';
      end if;
      new.is_featured := false;
      new.views_count := 0;
      new.rating_avg := 0;
      new.rating_count := 0;
      new.approved_at := null;
      new.approved_by := null;
      new.rejection_reason := null;
    end if;
    if new.status = 'pending' then
      new.submitted_at := now();
    end if;
    return new;
  end if;

  -- UPDATE
  if not privileged then
    if new.owner_id is distinct from old.owner_id then
      raise exception 'owner_id is immutable' using errcode = '42501';
    end if;

    if new.status is distinct from old.status then
      if not (
        (old.status in ('draft', 'rejected', 'inactive') and new.status = 'pending') or
        (old.status = 'pending' and new.status = 'draft') or
        (old.status = 'approved' and new.status = 'inactive')
      ) then
        raise exception 'listing transition % -> % is not allowed', old.status, new.status using errcode = '42501';
      end if;
    end if;

    material_change :=
      new.title is distinct from old.title or
      new.description is distinct from old.description or
      new.property_type is distinct from old.property_type or
      new.gender_preference is distinct from old.gender_preference or
      new.furnishing is distinct from old.furnishing or
      new.rent_amount is distinct from old.rent_amount or
      new.security_deposit is distinct from old.security_deposit or
      new.maintenance_amount is distinct from old.maintenance_amount or
      new.address_line1 is distinct from old.address_line1 or
      new.address_line2 is distinct from old.address_line2 or
      new.locality is distinct from old.locality or
      new.city_id is distinct from old.city_id or
      new.state is distinct from old.state or
      new.pincode is distinct from old.pincode or
      new.total_rooms is distinct from old.total_rooms or
      new.house_rules is distinct from old.house_rules or
      new.electricity_billing is distinct from old.electricity_billing or
      new.electricity_rate is distinct from old.electricity_rate or
      new.included_bills is distinct from old.included_bills or
      new.smoking_allowed is distinct from old.smoking_allowed or
      new.drinking_allowed is distinct from old.drinking_allowed or
      new.gate_closing_time is distinct from old.gate_closing_time or
      new.guest_policy is distinct from old.guest_policy or
      new.guests_until is distinct from old.guests_until;

    if old.status = 'approved' and new.status = 'approved' and material_change then
      new.status := 'pending';
    end if;
  else
    if new.status = 'approved' and old.status is distinct from 'approved' then
      new.approved_at := now();
      new.approved_by := coalesce(auth.uid(), new.approved_by);
      new.rejection_reason := null;
    end if;
    if new.status = 'rejected' and coalesce(trim(new.rejection_reason), '') = '' then
      raise exception 'rejection_reason is required when rejecting' using errcode = '23514';
    end if;
  end if;

  if new.status = 'pending' and old.status is distinct from 'pending' then
    new.submitted_at := now();
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Owner-requested cities. An owner whose city is not listed types its name;
-- request_city() returns the existing city (any case, active or not) or adds it
-- as inactive, so it stays out of public picklists until a listing in it is
-- approved (step 4). Owners cannot write public.cities directly (admin-only RLS).
-- ---------------------------------------------------------------------------
create or replace function public.request_city(p_name text, p_state text)
returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_name text := initcap(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  clean_state text := initcap(regexp_replace(trim(coalesce(p_state, '')), '\s+', ' ', 'g'));
  base_slug text;
  city_id smallint;
begin
  if auth.uid() is null or public.current_user_role() not in ('owner', 'admin') then
    raise exception 'only owners can add a city' using errcode = '42501';
  end if;
  if clean_name !~ '^[A-Za-z][A-Za-z .''-]{1,59}$' then
    raise exception 'enter a valid city name' using errcode = '22023';
  end if;
  if char_length(clean_state) not between 2 and 100 then
    raise exception 'enter the state' using errcode = '22023';
  end if;

  select c.id into city_id from public.cities c where lower(c.name) = lower(clean_name) limit 1;
  if city_id is not null then
    return city_id;
  end if;

  base_slug := trim(both '-' from regexp_replace(lower(clean_name), '[^a-z0-9]+', '-', 'g'));
  insert into public.cities (slug, name, state, is_active, sort_order)
  values (
    case when exists (select 1 from public.cities c where c.slug = base_slug)
      then base_slug || '-' || substr(md5(clean_state), 1, 4)
      else base_slug
    end,
    clean_name,
    clean_state,
    false,
    900
  )
  returning id into city_id;
  return city_id;
end;
$$;

revoke all on function public.request_city(text, text) from public, anon;
grant execute on function public.request_city(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Approving a listing activates its city, so tenants can find it in the
-- city filter and picklists.
-- ---------------------------------------------------------------------------
create or replace function public.activate_city_on_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.cities set is_active = true where id = new.city_id and not is_active;
  return null;
end;
$$;

revoke all on function public.activate_city_on_approval() from public, anon, authenticated;

create trigger properties_activate_city
  after insert or update of status on public.properties
  for each row
  when (new.status = 'approved')
  execute function public.activate_city_on_approval();

-- ---------------------------------------------------------------------------
-- 5. Names: the sign-up and profile forms now store proper case. Fix existing
-- names that were typed entirely in lower or upper case; mixed case (McDonald,
-- D'Souza) is left alone.
-- ---------------------------------------------------------------------------
update public.profiles
set first_name = initcap(first_name)
where first_name <> '' and (first_name = lower(first_name) or first_name = upper(first_name))
  and first_name <> initcap(first_name);

update public.profiles
set last_name = initcap(last_name)
where last_name <> '' and (last_name = lower(last_name) or last_name = upper(last_name))
  and last_name <> initcap(last_name);
