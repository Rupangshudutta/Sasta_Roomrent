-- 0034: Listing Partners and the referral program (issue #42).
--
-- Rules (decided by the product owner, Dec 20 2026):
--   * Every account gets its own referral code (SR-XXXXXX). A code can only be given at sign-up.
--   * Sasta Room pays the referrer a fixed amount (platform_settings.referral_reward_amount,
--     default 50 INR) for each referred OWNER, once that owner's first listing is approved.
--   * Each owner earns one reward, for one referrer. Nobody can refer themselves.
--   * Partners (role 'partner', 0033) also submit leads: an owner's name and mobile number. If
--     the owner later signs up without a code, the partner whose lead came first, and before the
--     owner's sign-up, gets the credit.
--   * Admin approves each partner account before it can add leads, approves every reward
--     before it can be paid, and records each payout (paid by hand, outside the site) once a
--     person has approved rewards worth at least platform_settings.referral_min_payout.
--
-- Everything is enforced here (constraints, triggers, RLS, SECURITY DEFINER RPCs that re-check
-- is_admin()). The app only shows it.

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------
alter table public.platform_settings
  add column referral_reward_amount numeric(10, 2) not null default 50.00
    check (referral_reward_amount between 0 and 100000),
  add column referral_min_payout numeric(10, 2) not null default 500.00
    check (referral_min_payout between 0 and 1000000);

-- ---------------------------------------------------------------------------
-- 2. Referral codes on profiles
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column referral_code text
    check (referral_code is null or referral_code ~ '^SR-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$'),
  add column referred_by uuid references public.profiles (id) on delete set null,
  add column referred_at timestamptz,
  add constraint profiles_not_self_referred check (referred_by is null or referred_by <> id);

create unique index profiles_referral_code_key on public.profiles (referral_code)
  where referral_code is not null;
create index profiles_referred_by_idx on public.profiles (referred_by) where referred_by is not null;

comment on column public.profiles.referral_code is
  'This account''s own code to share. Set by a trigger; cleared when the account is deleted.';
comment on column public.profiles.referred_by is
  'Who referred this account, from the code given at sign-up. Never changed afterwards.';

-- 6 characters from 32 (no 0/O, 1/I): about a billion codes. Each byte of gen_random_uuid()'s
-- first 6 is fully random, and 256 is a multiple of 32, so every character is equally likely.
create or replace function private.generate_referral_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  raw bytea;
  candidate text;
  i integer;
begin
  for attempt in 1..20 loop
    raw := uuid_send(gen_random_uuid());
    candidate := 'SR-';
    for i in 0..5 loop
      candidate := candidate || substr(alphabet, (get_byte(raw, i) % 32) + 1, 1);
    end loop;
    if not exists (select 1 from public.profiles where referral_code = candidate) then
      return candidate;
    end if;
  end loop;
  raise exception 'could not generate a unique referral code' using errcode = 'P0001';
end;
$$;
revoke all on function private.generate_referral_code() from public;

-- New accounts get a code; a deleted account loses it, so it can no longer be used.
create or replace function private.profiles_referral_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.referral_code is null and new.deleted_at is null then
      new.referral_code := private.generate_referral_code();
    end if;
  elsif new.deleted_at is not null then
    new.referral_code := null;
  elsif (new.referral_code is not null and new.referral_code is distinct from old.referral_code)
     or (new.referred_by is not null and new.referred_by is distinct from old.referred_by) then
    -- Codes and who referred whom are fixed once set (the fraud rule "only at sign-up").
    -- Clearing is allowed: ON DELETE SET NULL clears referred_by when a referrer is removed.
    raise exception 'referral details cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.profiles_referral_code() from public;

-- Existing accounts get their codes first, before the trigger below exists: once it does, it
-- refuses any change to a code, including this first one.
do $$
declare r record;
begin
  for r in select id from public.profiles where referral_code is null and deleted_at is null loop
    update public.profiles set referral_code = private.generate_referral_code() where id = r.id;
  end loop;
end;
$$;

create trigger profiles_referral_code before insert or update on public.profiles
  for each row execute function private.profiles_referral_code();

-- ---------------------------------------------------------------------------
-- 3. Partner accounts
-- ---------------------------------------------------------------------------
create type public.partner_status as enum ('pending', 'approved', 'rejected', 'suspended');

create table public.partner_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  work_area text check (work_area is null or char_length(work_area) <= 120),
  status public.partner_status not null default 'pending',
  review_note text check (review_note is null or char_length(review_note) <= 300),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index partner_profiles_status_idx on public.partner_profiles (status, created_at);
create index partner_profiles_reviewed_by_idx on public.partner_profiles (reviewed_by)
  where reviewed_by is not null;
create trigger partner_profiles_set_updated_at before update on public.partner_profiles
  for each row execute function public.set_updated_at();

alter table public.partner_profiles enable row level security;
grant select on public.partner_profiles to authenticated;
grant update (work_area) on public.partner_profiles to authenticated;
grant all on public.partner_profiles to service_role;

create policy "partner_profiles: read own or admin" on public.partner_profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "partner_profiles: update own work area" on public.partner_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Leads: an owner a partner has talked to
-- ---------------------------------------------------------------------------
create type public.referral_lead_status as enum ('submitted', 'contacted', 'joined', 'rejected');

create table public.referral_leads (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.profiles (id) on delete cascade,
  owner_name text not null check (char_length(owner_name) between 2 and 100),
  owner_phone text not null check (owner_phone ~ '^[6-9][0-9]{9}$'),
  area text check (area is null or char_length(area) <= 150),
  notes text check (notes is null or char_length(notes) <= 1000),
  status public.referral_lead_status not null default 'submitted',
  matched_owner_id uuid references public.profiles (id) on delete set null,
  admin_note text check (admin_note is null or char_length(admin_note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One open lead per mobile number across all partners: the first partner keeps it.
create unique index referral_leads_open_phone_key on public.referral_leads (owner_phone)
  where status <> 'rejected';
create index referral_leads_partner_idx on public.referral_leads (partner_id, created_at desc);
create index referral_leads_status_idx on public.referral_leads (status, created_at desc);
create index referral_leads_matched_owner_idx on public.referral_leads (matched_owner_id)
  where matched_owner_id is not null;
create trigger referral_leads_set_updated_at before update on public.referral_leads
  for each row execute function public.set_updated_at();

-- Who may add a lead, for which number. Runs for every writer, so it holds for the API too.
create or replace function private.referral_leads_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  partner public.profiles%rowtype;
begin
  select * into partner from public.profiles where id = new.partner_id;
  if not found or partner.role <> 'partner' or not partner.is_active or partner.deleted_at is not null
     or not exists (
       select 1 from public.partner_profiles pp where pp.user_id = new.partner_id and pp.status = 'approved'
     ) then
    raise exception 'only approved partners can add leads' using errcode = '42501';
  end if;
  if partner.phone is not null and partner.phone = new.owner_phone then
    raise exception 'you cannot add your own mobile number as a lead' using errcode = '23514';
  end if;
  if exists (select 1 from public.profiles p where p.phone = new.owner_phone) then
    raise exception 'this mobile number already has a Sasta Room account' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.referral_leads_check() from public;

create trigger referral_leads_check before insert on public.referral_leads
  for each row execute function private.referral_leads_check();

alter table public.referral_leads enable row level security;
grant select on public.referral_leads to authenticated;
grant insert (partner_id, owner_name, owner_phone, area, notes) on public.referral_leads to authenticated;
grant all on public.referral_leads to service_role;

create policy "referral_leads: read own or admin" on public.referral_leads
  for select to authenticated
  using (partner_id = (select auth.uid()) or (select private.is_admin()));
create policy "referral_leads: partner adds own" on public.referral_leads
  for insert to authenticated
  with check (partner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Payouts and rewards
-- ---------------------------------------------------------------------------
create type public.referral_reward_status as enum ('pending', 'approved', 'rejected', 'paid');
create type public.referral_source as enum ('code', 'lead');

create table public.referral_payouts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete restrict,
  amount numeric(10, 2) not null check (amount > 0),
  reward_count integer not null check (reward_count > 0),
  method public.payout_method not null,
  -- Masked: "UPI name@bank" or "Bank account ending 1234". Never the full account number.
  destination text not null check (char_length(destination) between 3 and 250),
  reference text not null check (char_length(reference) between 3 and 60),
  paid_by uuid references public.profiles (id) on delete set null,
  paid_at timestamptz not null default now()
);
create index referral_payouts_recipient_idx on public.referral_payouts (recipient_id, paid_at desc);
create index referral_payouts_paid_by_idx on public.referral_payouts (paid_by) where paid_by is not null;

create table public.referral_rewards (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles (id) on delete restrict,
  -- One reward per owner, ever: the unique key is the "each owner counts once" rule.
  referred_owner_id uuid not null unique references public.profiles (id) on delete restrict,
  -- "Asha O.": the referrer cannot read the owner's profile (RLS), so the name they see is
  -- copied here, shortened to first name and initial.
  owner_label text not null check (char_length(owner_label) between 1 and 120),
  property_id uuid references public.properties (id) on delete set null,
  source public.referral_source not null,
  lead_id uuid references public.referral_leads (id) on delete set null,
  amount numeric(10, 2) not null check (amount > 0),
  status public.referral_reward_status not null default 'pending',
  review_note text check (review_note is null or char_length(review_note) <= 300),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  payout_id uuid references public.referral_payouts (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint referral_rewards_not_self check (referrer_id <> referred_owner_id),
  constraint referral_rewards_paid_has_payout check ((status = 'paid') = (payout_id is not null))
);
create index referral_rewards_referrer_idx on public.referral_rewards (referrer_id, status, created_at desc);
create index referral_rewards_status_idx on public.referral_rewards (status, created_at);
create index referral_rewards_property_idx on public.referral_rewards (property_id) where property_id is not null;
create index referral_rewards_lead_idx on public.referral_rewards (lead_id) where lead_id is not null;
create index referral_rewards_reviewed_by_idx on public.referral_rewards (reviewed_by) where reviewed_by is not null;
create index referral_rewards_payout_idx on public.referral_rewards (payout_id) where payout_id is not null;
create trigger referral_rewards_set_updated_at before update on public.referral_rewards
  for each row execute function public.set_updated_at();

alter table public.referral_rewards enable row level security;
alter table public.referral_payouts enable row level security;
grant select on public.referral_rewards, public.referral_payouts to authenticated;
grant all on public.referral_rewards, public.referral_payouts to service_role;

create policy "referral_rewards: read own or admin" on public.referral_rewards
  for select to authenticated
  using (referrer_id = (select auth.uid()) or (select private.is_admin()));
create policy "referral_payouts: read own or admin" on public.referral_payouts
  for select to authenticated
  using (recipient_id = (select auth.uid()) or (select private.is_admin()));

-- Called when an owner's listing becomes approved. Creates the owner's one reward, if they were
-- referred and nothing has been earned for them yet.
create or replace function private.create_referral_reward(p_owner_id uuid, p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_row public.profiles%rowtype;
  reward numeric(10, 2);
  referrer uuid;
  ref_row public.profiles%rowtype;
  src public.referral_source := 'code';
  lead uuid;
begin
  if exists (select 1 from public.referral_rewards where referred_owner_id = p_owner_id) then
    return;
  end if;
  select * into owner_row from public.profiles where id = p_owner_id;
  if not found or owner_row.role <> 'owner' or owner_row.deleted_at is not null then
    return;
  end if;
  select referral_reward_amount into reward from public.platform_settings where id = 1;
  if coalesce(reward, 0) <= 0 then
    return;
  end if;

  referrer := owner_row.referred_by;
  if referrer is null and owner_row.phone is not null then
    -- No code at sign-up: the first open lead for this number, added before the owner joined.
    select l.id, l.partner_id into lead, referrer
      from public.referral_leads l
     where l.owner_phone = owner_row.phone
       and l.status <> 'rejected'
       and l.created_at < owner_row.created_at
     order by l.created_at
     limit 1;
    src := 'lead';
  end if;
  if referrer is null or referrer = p_owner_id then
    return;
  end if;

  select * into ref_row from public.profiles where id = referrer;
  if not found or ref_row.deleted_at is not null or not ref_row.is_active or ref_row.role = 'admin' then
    return;
  end if;
  if ref_row.role = 'partner' and exists (
    select 1 from public.partner_profiles pp
     where pp.user_id = referrer and pp.status in ('rejected', 'suspended')
  ) then
    return;
  end if;

  insert into public.referral_rewards (referrer_id, referred_owner_id, owner_label, property_id, source, lead_id, amount)
  values (
    referrer, p_owner_id,
    left(trim(owner_row.first_name || ' ' || coalesce(nullif(left(owner_row.last_name, 1), '') || '.', '')), 120),
    p_property_id, src, lead, reward
  )
  on conflict (referred_owner_id) do nothing;
  if not found then
    return;
  end if;

  if lead is not null then
    update public.referral_leads set status = 'joined', matched_owner_id = p_owner_id where id = lead;
  end if;
  perform public.notify_user(referrer, 'system', 'You earned a referral reward',
    format('%s, whom you referred, has a listing live now. Rs %s is waiting for our team''s review.',
      owner_row.first_name, reward),
    case ref_row.role when 'partner' then '/partner' when 'owner' then '/owner/referrals' else '/dashboard/referrals' end);
end;
$$;
revoke all on function private.create_referral_reward(uuid, uuid) from public;

create or replace function private.properties_referral_reward()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.create_referral_reward(new.owner_id, new.id);
  return new;
end;
$$;
revoke all on function private.properties_referral_reward() from public;

-- Approval by admin (approve_listing) or auto-approval on insert both land here.
create trigger properties_referral_reward_on_insert after insert on public.properties
  for each row when (new.status = 'approved')
  execute function private.properties_referral_reward();
create trigger properties_referral_reward_on_approve after update of status on public.properties
  for each row when (new.status = 'approved' and old.status is distinct from 'approved')
  execute function private.properties_referral_reward();

-- ---------------------------------------------------------------------------
-- 6. Sign-up: partner role and the referral code
-- Same function as 0019, plus: 'partner' is accepted (never 'admin'), a partner gets a
-- pending partner_profiles row, and a valid referral_code sets referred_by. An unknown code is
-- ignored here so a sign-up never fails inside the trigger; registerAction checks the code
-- first and tells the person.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_role text := coalesce(new.raw_user_meta_data ->> 'role', 'tenant');
  resolved_role public.user_role;
  given_phone text := nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'phone', ''), '\D', '', 'g'), '');
  given_code text := nullif(upper(trim(coalesce(new.raw_user_meta_data ->> 'referral_code', ''))), '');
  referrer uuid;
begin
  resolved_role := case requested_role
    when 'owner' then 'owner'::public.user_role
    when 'partner' then 'partner'::public.user_role
    else 'tenant'::public.user_role
  end;

  if given_code is not null then
    select p.id into referrer
      from public.profiles p
     where p.referral_code = given_code
       and p.deleted_at is null
       and p.is_active
       and p.role <> 'admin';
  end if;

  insert into public.profiles (id, role, first_name, last_name, phone, email, referred_by, referred_at)
  values (
    new.id,
    resolved_role,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''), split_part(coalesce(new.email, 'user'), '@', 1)),
    coalesce(trim(new.raw_user_meta_data ->> 'last_name'), ''),
    case when given_phone ~ '^[6-9][0-9]{9}$' then given_phone else null end,
    new.email::extensions.citext,
    referrer,
    case when referrer is not null then now() else null end
  )
  on conflict (id) do nothing;

  if resolved_role = 'owner' then
    insert into public.owner_profiles (user_id, business_name, business_type, experience)
    values (
      new.id,
      nullif(trim(new.raw_user_meta_data ->> 'business_name'), ''),
      case
        when new.raw_user_meta_data ->> 'business_type' in ('individual', 'company', 'agency', 'broker')
        then (new.raw_user_meta_data ->> 'business_type')::public.business_type
        else null
      end,
      case
        when new.raw_user_meta_data ->> 'experience' in ('0-1', '1-3', '3-5', '5+')
        then new.raw_user_meta_data ->> 'experience'
        else null
      end
    )
    on conflict (user_id) do nothing;
  elsif resolved_role = 'partner' then
    insert into public.partner_profiles (user_id, work_area)
    values (new.id, left(nullif(trim(new.raw_user_meta_data ->> 'work_area'), ''), 120))
    on conflict (user_id) do nothing;
  end if;

  return new;
end;
$$;

-- Lets the sign-up form say "this code is not valid" before an account is created. Codes are
-- meant to be shared, so confirming that one exists reveals nothing private.
create or replace function public.referral_code_exists(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
     where p.referral_code = upper(trim(p_code))
       and p.deleted_at is null and p.is_active and p.role <> 'admin'
  );
$$;
revoke all on function public.referral_code_exists(text) from public, anon, authenticated;
grant execute on function public.referral_code_exists(text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Payout details: any account that can earn (not only owners) may hold them
-- ---------------------------------------------------------------------------
create or replace function private.owner_payout_accounts_check_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles
     where id = new.owner_id and role in ('owner', 'partner', 'tenant') and deleted_at is null
  ) then
    raise exception 'payout details cannot be added to this account' using errcode = '42501';
  end if;
  return new;
end;
$$;
comment on table public.owner_payout_accounts is
  'Where Sasta Room sends money to an account: booking tokens for owners, referral rewards for anyone. owner_id is the account, whatever its role.';

-- ---------------------------------------------------------------------------
-- 8. Account deletion: drop a partner's leads (other people's numbers), cancel unpaid rewards
-- ---------------------------------------------------------------------------
create or replace function private.profiles_referrals_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.referral_leads where partner_id = new.id;
  delete from public.partner_profiles where user_id = new.id;
  update public.referral_rewards
     set status = 'rejected', review_note = 'Account closed before payout'
   where referrer_id = new.id and status in ('pending', 'approved');
  return new;
end;
$$;
revoke all on function private.profiles_referrals_on_delete() from public;

create trigger profiles_referrals_on_delete after update of deleted_at on public.profiles
  for each row when (new.deleted_at is not null and old.deleted_at is null)
  execute function private.profiles_referrals_on_delete();

-- ---------------------------------------------------------------------------
-- 9. Totals for the signed-in person (runs under their RLS)
-- ---------------------------------------------------------------------------
create or replace function public.my_referral_totals()
returns table (pending_amount numeric, approved_amount numeric, paid_amount numeric, owners_referred bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    coalesce(sum(amount) filter (where status = 'pending'), 0),
    coalesce(sum(amount) filter (where status = 'approved'), 0),
    coalesce(sum(amount) filter (where status = 'paid'), 0),
    count(*) filter (where status <> 'rejected')
  from public.referral_rewards
  where referrer_id = (select auth.uid());
$$;
revoke all on function public.my_referral_totals() from public, anon;
grant execute on function public.my_referral_totals() to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Admin RPCs. Each re-checks is_admin(), writes the audit log and tells the person.
-- ---------------------------------------------------------------------------
create or replace function public.review_partner(p_user_id uuid, p_status public.partner_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if p_status = 'pending' then
    raise exception 'choose approved, rejected or suspended' using errcode = '22023';
  end if;
  update public.partner_profiles
     set status = p_status,
         review_note = nullif(left(trim(coalesce(p_note, '')), 300), ''),
         reviewed_at = now(),
         reviewed_by = auth.uid()
   where user_id = p_user_id;
  if not found then
    raise exception 'partner not found' using errcode = 'P0002';
  end if;
  perform public.write_audit('partner.' || p_status::text, 'profile', p_user_id::text,
    jsonb_build_object('note', p_note));
  perform public.notify_user(p_user_id, 'system',
    case p_status
      when 'approved' then 'Your partner account is approved'
      when 'rejected' then 'Your partner application was not approved'
      else 'Your partner account is paused'
    end,
    case p_status
      when 'approved' then 'You can now add room owners as leads from your partner dashboard.'
      else coalesce(nullif(trim(p_note), ''), 'Contact support if you have questions.')
    end,
    '/partner');
end;
$$;

create or replace function public.review_referral_reward(p_reward_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.referral_rewards%rowtype;
  ref_role public.user_role;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  select * into r from public.referral_rewards where id = p_reward_id for update;
  if not found then
    raise exception 'reward not found' using errcode = 'P0002';
  end if;
  if r.status = 'paid' then
    raise exception 'this reward is already paid' using errcode = '23514';
  end if;
  if p_approve and r.status <> 'pending' then
    raise exception 'only a pending reward can be approved' using errcode = '23514';
  end if;
  if not p_approve and r.status = 'rejected' then
    return;
  end if;
  if not p_approve and nullif(trim(coalesce(p_note, '')), '') is null then
    raise exception 'give a reason for rejecting' using errcode = '23514';
  end if;

  update public.referral_rewards
     set status = case when p_approve then 'approved'::public.referral_reward_status else 'rejected' end,
         review_note = nullif(left(trim(coalesce(p_note, '')), 300), ''),
         reviewed_at = now(),
         reviewed_by = auth.uid()
   where id = p_reward_id;

  select role into ref_role from public.profiles where id = r.referrer_id;
  perform public.write_audit(case when p_approve then 'referral.approve' else 'referral.reject' end,
    'referral_reward', p_reward_id::text, jsonb_build_object('note', p_note, 'amount', r.amount));
  perform public.notify_user(r.referrer_id, 'system',
    case when p_approve then 'Referral reward approved' else 'Referral reward not approved' end,
    case when p_approve
      then format('Rs %s is added to your balance. We pay once your approved rewards reach the minimum.', r.amount)
      else coalesce(nullif(trim(p_note), ''), 'Contact support if you have questions.')
    end,
    case ref_role when 'partner' then '/partner' when 'owner' then '/owner/referrals' else '/dashboard/referrals' end);
end;
$$;

create or replace function public.update_referral_lead(p_lead_id uuid, p_status public.referral_lead_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if p_status not in ('contacted', 'rejected') then
    raise exception 'a lead can be marked contacted or rejected' using errcode = '22023';
  end if;
  update public.referral_leads
     set status = p_status, admin_note = nullif(left(trim(coalesce(p_note, '')), 300), '')
   where id = p_lead_id and status <> 'joined';
  if not found then
    raise exception 'lead not found or already joined' using errcode = 'P0002';
  end if;
  perform public.write_audit('lead.' || p_status::text, 'referral_lead', p_lead_id::text,
    jsonb_build_object('note', p_note));
end;
$$;

-- Records a payout the admin has already sent by hand: every approved reward of the person,
-- once their total reaches the minimum and payout details are on file.
create or replace function public.record_referral_payout(p_recipient_id uuid, p_reference text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  acct public.owner_payout_accounts%rowtype;
  total numeric(10, 2);
  n integer;
  min_payout numeric(10, 2);
  payout uuid;
  ref text := trim(coalesce(p_reference, ''));
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if char_length(ref) not between 3 and 60 then
    raise exception 'enter the payment reference (UTR), 3 to 60 characters' using errcode = '23514';
  end if;
  select * into acct from public.owner_payout_accounts where owner_id = p_recipient_id;
  if not found then
    raise exception 'this person has no payout details yet' using errcode = '23514';
  end if;

  -- Lock the rewards being paid so a second click or a parallel review cannot double count.
  perform 1 from public.referral_rewards
   where referrer_id = p_recipient_id and status = 'approved'
   for update;
  select coalesce(sum(amount), 0), count(*) into total, n
    from public.referral_rewards
   where referrer_id = p_recipient_id and status = 'approved';
  select referral_min_payout into min_payout from public.platform_settings where id = 1;
  if n = 0 or total < coalesce(min_payout, 0) then
    raise exception 'approved rewards (Rs %) are below the minimum payout (Rs %)', total, min_payout
      using errcode = '23514';
  end if;

  insert into public.referral_payouts (recipient_id, amount, reward_count, method, destination, reference, paid_by)
  values (
    p_recipient_id, total, n, acct.method,
    case acct.method
      when 'upi' then 'UPI ' || acct.upi_vpa
      else 'Bank account ending ' || acct.bank_account_last4 || ' (' || acct.bank_ifsc || ')'
    end,
    ref, auth.uid()
  )
  returning id into payout;

  update public.referral_rewards
     set status = 'paid', payout_id = payout
   where referrer_id = p_recipient_id and status = 'approved';

  perform public.write_audit('referral.payout', 'referral_payout', payout::text,
    jsonb_build_object('recipient', p_recipient_id, 'amount', total, 'rewards', n, 'reference', ref));
  perform public.notify_user(p_recipient_id, 'system', 'Referral payout sent',
    format('We sent Rs %s for %s referral(s). Payment reference %s.', total, n, ref), null);
  return payout;
end;
$$;

-- People whose approved rewards reach the minimum, for the admin payout list.
create or replace function public.admin_referral_balances(p_limit integer default 50, p_offset integer default 0)
returns table (
  recipient_id uuid, first_name text, last_name text, role public.user_role, phone text,
  approved_amount numeric, approved_count bigint, has_payout_details boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query
    select p.id, p.first_name, p.last_name, p.role, p.phone,
           sum(r.amount)::numeric, count(*),
           exists (select 1 from public.owner_payout_accounts a where a.owner_id = p.id)
      from public.referral_rewards r
      join public.profiles p on p.id = r.referrer_id
     where r.status = 'approved'
     group by p.id
    having sum(r.amount) >= (select s.referral_min_payout from public.platform_settings s where s.id = 1)
     order by sum(r.amount) desc, p.id
     limit greatest(least(coalesce(p_limit, 50), 200), 1)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- An admin making someone a partner has approved them already.
create or replace function public.set_user_role(p_user_id uuid, p_role public.user_role)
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
    raise exception 'you cannot change your own role' using errcode = '42501';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
  if p_role = 'owner' then
    insert into public.owner_profiles (user_id) values (p_user_id) on conflict (user_id) do nothing;
  elsif p_role = 'partner' then
    insert into public.partner_profiles (user_id, status, reviewed_at, reviewed_by)
    values (p_user_id, 'approved', now(), auth.uid())
    on conflict (user_id) do nothing;
  end if;
  perform public.write_audit('user.set_role', 'profile', p_user_id::text, jsonb_build_object('role', p_role));
end;
$$;

revoke all on function public.review_partner(uuid, public.partner_status, text) from public, anon;
revoke all on function public.review_referral_reward(uuid, boolean, text) from public, anon;
revoke all on function public.update_referral_lead(uuid, public.referral_lead_status, text) from public, anon;
revoke all on function public.record_referral_payout(uuid, text) from public, anon;
revoke all on function public.admin_referral_balances(integer, integer) from public, anon;
grant execute on function public.review_partner(uuid, public.partner_status, text) to authenticated, service_role;
grant execute on function public.review_referral_reward(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.update_referral_lead(uuid, public.referral_lead_status, text) to authenticated, service_role;
grant execute on function public.record_referral_payout(uuid, text) to authenticated, service_role;
grant execute on function public.admin_referral_balances(integer, integer) to authenticated, service_role;
