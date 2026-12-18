-- 0029: one account per email and per mobile number (issue #30).
--
-- Why: sign-up only checked the email (Supabase Auth keeps auth.users.email unique), and
-- nothing checked profiles.phone. The same number could register again with a second email,
-- as a tenant or as an owner, or be copied onto another account from the profile page.
--
-- Enforcement lives here, in unique indexes, so it holds for every path (sign-up trigger,
-- profile edit, admin tools) and for two sign-ups racing each other. The app pre-checks the
-- number with phone_belongs_to_other_account() only to show a friendly message; the index is
-- the real rule.
--
-- Both indexes are partial (`where ... is not null`): a deleted account (#29) has its phone
-- and email cleared, so its number and address can be used for a new account.
--
-- Phone values are already normalised to 10 digits by the profiles check constraint (0002)
-- and the app's indianPhoneSchema, so a plain equality index is enough. profiles.email is
-- citext, so its unique index ignores case like Supabase Auth does.

-- ---------------------------------------------------------------------------
-- 1. Refuse to run over existing duplicates. Clearing someone's number or email silently
--    would change live accounts; an admin decides which account keeps it, then reruns.
--    Find them with:
--      select phone, array_agg(id order by created_at) from public.profiles
--       where phone is not null group by phone having count(*) > 1;
-- ---------------------------------------------------------------------------
do $$
declare
  dup_phones integer;
  dup_emails integer;
begin
  select count(*) into dup_phones from (
    select phone from public.profiles where phone is not null group by phone having count(*) > 1
  ) d;
  select count(*) into dup_emails from (
    select email from public.profiles where email is not null group by email having count(*) > 1
  ) d;
  if dup_phones > 0 or dup_emails > 0 then
    raise exception 'cannot enforce one account per contact: % mobile number(s) and % email(s) are shared by more than one profile', dup_phones, dup_emails
      using hint = 'Clear the phone (or fix the email) on the extra accounts, then apply this migration again. The query is in the migration header.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The rule itself.
-- ---------------------------------------------------------------------------
create unique index profiles_phone_key on public.profiles (phone) where phone is not null;

-- Replaces the plain lookup index from 0012; a unique index serves the same admin searches.
drop index if exists public.profiles_email_idx;
create unique index profiles_email_key on public.profiles (email) where email is not null;

-- ---------------------------------------------------------------------------
-- 3. Pre-check used by registerAction to show "this number is already linked to an account"
--    before Supabase Auth creates anything (a failed trigger only surfaces as a generic 500).
--
--    p_email: the address being registered. A profile with that same email is not "another"
--    account: it is the same auth user signing up again (Supabase Auth then answers for the
--    email), so it is not reported here.
--
--    Service role only: anyone able to call it could test which numbers have accounts.
-- ---------------------------------------------------------------------------
create or replace function public.phone_belongs_to_other_account(p_phone text, p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
     where p.phone = p_phone
       -- lower() rather than citext's = : with an empty search_path that operator is not
       -- found and the comparison would silently become case-sensitive.
       and lower(p.email::text) is distinct from lower(p_email)
  );
$$;

revoke all on function public.phone_belongs_to_other_account(text, text) from public, anon, authenticated;
grant execute on function public.phone_belongs_to_other_account(text, text) to service_role;
