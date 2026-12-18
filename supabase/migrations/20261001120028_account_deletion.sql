-- 0028: self-service account deletion (issue #28).
--
-- Why not a plain delete of auth.users: properties, bookings and payments reference profiles
-- with ON DELETE RESTRICT, and booking/payment rows must stay for accounting and for the other
-- party's history. So a deleted account keeps its profiles row as an anonymised tombstone and
-- its auth.users row is soft-deleted by Supabase Auth (deleteUser(id, true): email and phone
-- obfuscated, password cleared, sessions revoked). Everything personal is removed here.
--
-- Flow (features/profile/actions.ts deleteAccountAction):
--   1. the server re-checks the password, then calls delete_account_data() with the secret key;
--   2. it removes the returned listing photos from Storage;
--   3. it soft-deletes the auth user.
-- The RPC runs in one transaction, so step 1 either applies completely or not at all.

alter table public.profiles add column if not exists deleted_at timestamptz;
comment on column public.profiles.deleted_at is
  'Set when the user deleted their account. The row is kept, anonymised, because bookings and payments reference it.';

-- ---------------------------------------------------------------------------
-- delete_account_data: the database half of account deletion.
-- Returns the storage paths of every photo that belonged to the user's listings, so the
-- server can remove the files (SQL cannot delete Storage objects through the API).
-- ---------------------------------------------------------------------------
create or replace function public.delete_account_data(p_user_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  prof public.profiles%rowtype;
  photo_paths text[];
  bk record;
begin
  -- Lock the profile: two concurrent deletions of the same account run one after the other.
  select * into prof from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'account not found' using errcode = 'P0002';
  end if;
  if prof.deleted_at is not null then
    -- Already done (a retry after Storage or Auth failed). Nothing personal is left.
    return array[]::text[];
  end if;
  if prof.role = 'admin' then
    raise exception 'admin accounts cannot be deleted here. Ask another admin to change your role first' using errcode = '42501';
  end if;

  -- Lock every booking the user is a party to, so an owner cannot accept a request halfway.
  perform 1 from public.bookings
   where tenant_id = p_user_id or owner_id = p_user_id
   for update;

  if exists (
    select 1 from public.bookings
     where (tenant_id = p_user_id or owner_id = p_user_id)
       and status in ('accepted', 'active')
  ) then
    raise exception 'you have an accepted or active booking. Finish or cancel it before deleting your account' using errcode = '23514';
  end if;

  -- Open requests the user sent: cancel them and tell each owner. bookings_notify() would
  -- address the cancellation to the tenant here (auth.uid() is null for the server), and the
  -- tenant's notifications are deleted below, so the owner is notified explicitly.
  for bk in
    select b.id, b.owner_id, p.title
      from public.bookings b
      join public.properties p on p.id = b.property_id
     where b.tenant_id = p_user_id and b.status = 'pending'
  loop
    update public.bookings
       set status = 'cancelled', cancel_reason = 'The tenant closed their account'
     where id = bk.id;
    perform public.notify_user(bk.owner_id, 'booking_cancelled',
      'A request was cancelled',
      format('The tenant closed their account, so their request for "%s" was cancelled.', bk.title),
      '/owner/bookings/' || bk.id::text);
  end loop;

  -- Open requests the user received as an owner: decline them (the tenant is notified by
  -- bookings_notify()).
  update public.bookings
     set status = 'rejected', owner_note = 'The owner closed their account.'
   where owner_id = p_user_id and status = 'pending';

  -- Listing photos: collect the paths for Storage, then drop the rows.
  select coalesce(array_agg(ph.storage_path order by ph.storage_path), array[]::text[])
    into photo_paths
    from public.property_photos ph
    join public.properties p on p.id = ph.property_id
   where p.owner_id = p_user_id;

  delete from public.property_photos ph
   using public.properties p
   where p.id = ph.property_id and p.owner_id = p_user_id;

  -- Listings that were never booked go completely (amenities, favorites and reviews cascade).
  delete from public.properties p
   where p.owner_id = p_user_id
     and not exists (select 1 from public.bookings b where b.property_id = p.id);

  -- Listings with booking history stay, hidden from everyone but the parties and admins, so
  -- past tenants' bookings and payments still resolve.
  update public.properties
     set status = 'inactive', is_featured = false
   where owner_id = p_user_id and status <> 'inactive';

  -- The user's own content and activity. Deleting reviews recomputes listing ratings.
  delete from public.reviews where tenant_id = p_user_id;
  delete from public.favorites where user_id = p_user_id;
  delete from public.notifications where user_id = p_user_id;
  delete from public.owner_profiles where user_id = p_user_id;

  update public.profiles
     set first_name = 'Deleted',
         last_name = 'user',
         phone = null,
         avatar_url = null,
         email = null,
         is_active = false,
         deleted_at = now()
   where id = p_user_id;

  perform public.write_audit('user.delete_account', 'profile', p_user_id::text,
    jsonb_build_object('role', prof.role, 'photos', coalesce(array_length(photo_paths, 1), 0)));

  return photo_paths;
end;
$$;

revoke all on function public.delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_data(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Supabase Auth's soft delete overwrites auth.users.email with a hash. Keep that hash out of
-- the profile copy (0012): a deleted account has no email.
-- ---------------------------------------------------------------------------
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
       set email = case when new.deleted_at is null then new.email::extensions.citext end
     where id = new.id;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Contact details of a deleted party are gone: no phone (not even the listing's contact
-- number) and no email (auth.users.email is a hash after the soft delete).
-- Same reveal rules as 0009 otherwise.
-- ---------------------------------------------------------------------------
create or replace function public.get_booking_contacts(p_booking_id uuid)
returns table (party text, full_name text, phone text, email text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  bk public.bookings%rowtype;
  actor uuid := auth.uid();
begin
  select * into bk from public.bookings where id = p_booking_id;
  if not found then
    return;
  end if;

  if actor = bk.owner_id or public.is_admin() then
    return query
      select 'tenant'::text, trim(p.first_name || ' ' || p.last_name),
             case when p.deleted_at is null then p.phone end,
             case when p.deleted_at is null then u.email::text end
        from public.profiles p
        join auth.users u on u.id = p.id
       where p.id = bk.tenant_id;
  end if;

  if (actor = bk.tenant_id and bk.status in ('accepted', 'active', 'completed')) or public.is_admin() then
    return query
      select 'owner'::text, trim(p.first_name || ' ' || p.last_name),
             case when p.deleted_at is null then coalesce(pr.contact_phone, p.phone) end,
             case when p.deleted_at is null then u.email::text end
        from public.profiles p
        join auth.users u on u.id = p.id
        left join public.properties pr on pr.id = bk.property_id
       where p.id = bk.owner_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- An admin must not "reactivate" a deleted account: it has no sign-in and no details left.
-- Same body as 0009 plus that guard.
-- ---------------------------------------------------------------------------
create or replace function public.set_user_active(p_user_id uuid, p_active boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'you cannot change your own active status' using errcode = '42501';
  end if;
  if p_active and exists (select 1 from public.profiles where id = p_user_id and deleted_at is not null) then
    raise exception 'this account was deleted by its owner and cannot be reactivated' using errcode = '42501';
  end if;
  update public.profiles set is_active = p_active where id = p_user_id;
  perform public.write_audit(case when p_active then 'user.activate' else 'user.block' end, 'profile', p_user_id::text,
    jsonb_build_object('reason', p_reason));
end;
$$;
