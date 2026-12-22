-- 0040: Google Maps location on a listing (issue #64).
--
-- An owner can paste the Google Maps link of the place, or use their phone's location, which
-- stores latitude/longitude (columns that exist since 0005) and a link built from them.
-- Only Google Maps links are accepted, so a listing can never send visitors to another site.
-- Changing the location of an approved listing sends it back to review, as an address change
-- does (properties_enforce_lifecycle, body as in 0020 plus three columns).

alter table public.properties
  add column map_url text
  constraint properties_map_url_google check (
    map_url is null or (
      char_length(map_url) <= 500
      and map_url !~ '[[:space:]<>"]'
      and map_url ~ '^https://(maps\.app\.goo\.gl/|goo\.gl/maps/|(www\.)?google\.(com|co\.in)/maps|maps\.google\.(com|co\.in)/)'
    )
  );

-- A pin needs both halves. NOT VALID: checked for every new or changed row, without failing the
-- migration on a row that some old import left half set.
alter table public.properties
  add constraint properties_lat_lng_together check ((latitude is null) = (longitude is null)) not valid;

-- Select and insert are table-level grants (0017) and cover the new column; update is per column.
grant update (map_url) on public.properties to authenticated;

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
      new.guests_until is distinct from old.guests_until or
      -- 0040: moving the map pin is a change of address, so it is reviewed again too.
      new.map_url is distinct from old.map_url or
      new.latitude is distinct from old.latitude or
      new.longitude is distinct from old.longitude;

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
