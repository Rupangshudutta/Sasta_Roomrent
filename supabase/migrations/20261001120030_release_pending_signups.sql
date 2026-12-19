-- 0030: free the email and mobile number of sign-ups nobody ever confirmed (issues #24, #36).
--
-- Why: with "Confirm email" on, Supabase Auth creates the auth user, and handle_new_user() the
-- profile with its unique phone (0029), before the address is proven. A mistyped email would
-- otherwise lock the person's number to an account nobody can ever confirm.
--
-- Why here and not at sign-up: the first version (PR #34) deleted such accounts from inside
-- registerAction, keyed on the email or number a visitor typed. That let any visitor remove
-- someone else's waiting sign-up by typing their number, and it read the account and deleted
-- it in two separate Auth calls, so an account confirmed in between could be deleted. This
-- function runs only from the Worker's hourly Cron Trigger (lib/maintenance), takes no input,
-- and deletes each row with a single DELETE whose WHERE re-checks every condition. Postgres
-- re-evaluates that WHERE on the locked, current row, so an account that is confirmed, signs
-- in or gets a fresh link at that moment no longer matches and is kept.
--
-- What counts as a sign-up nobody finished (all must hold):
--   * a confirmation email was sent (confirmation_sent_at set). Accounts made by an admin, by
--     SQL or while confirmation was off have none and are never touched;
--   * never confirmed by email or phone, never signed in, not invited, not banned, not
--     soft-deleted (account deletion, 0028);
--   * its last link went out more than 24 hours ago. The link itself lives 1 hour (Email OTP
--     Expiration), so a person who finds the mail late can still ask for a new one for a day.
--     Each resend moves confirmation_sent_at and restarts the 24 hours.
--
-- Deleting the auth.users row removes its identities and sessions (Supabase Auth's own foreign
-- keys) and the profile rows (cascade, supabase/tests/180). An account that something else
-- still references (properties, bookings and payments use ON DELETE RESTRICT) cannot be one
-- nobody signed in to, but if it happens the row is skipped rather than failing the batch.
--
-- Returns how many accounts were removed. At most p_limit (default 500) per call; the next
-- hourly run takes the rest. Service role only.

create or replace function public.release_expired_pending_signups(p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  hold constant interval := interval '24 hours';
  candidate uuid;
  removed integer := 0;
  n integer;
begin
  for candidate in
    select u.id
      from auth.users u
     where u.confirmation_sent_at is not null
       and u.confirmation_sent_at < now() - hold
       and u.email_confirmed_at is null
       and u.phone_confirmed_at is null
       and u.last_sign_in_at is null
       and u.invited_at is null
       and u.banned_until is null
       and u.deleted_at is null
     order by u.confirmation_sent_at
     limit greatest(least(coalesce(p_limit, 500), 1000), 0)
  loop
    begin
      -- Same conditions again, in the statement that deletes: this is the check that counts.
      delete from auth.users u
       where u.id = candidate
         and u.confirmation_sent_at is not null
         and u.confirmation_sent_at < now() - hold
         and u.email_confirmed_at is null
         and u.phone_confirmed_at is null
         and u.last_sign_in_at is null
         and u.invited_at is null
         and u.banned_until is null
         and u.deleted_at is null;
      get diagnostics n = row_count;
      removed := removed + n;
    exception when foreign_key_violation then
      -- Something still points at this account; leave it for an admin.
      raise warning 'release_expired_pending_signups: kept % (still referenced)', candidate;
    end;
  end loop;
  return removed;
end;
$$;

revoke all on function public.release_expired_pending_signups(integer) from public, anon, authenticated;
grant execute on function public.release_expired_pending_signups(integer) to service_role;
