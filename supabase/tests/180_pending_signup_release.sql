-- Releasing unconfirmed sign-ups (issues #24, #36): release_expired_pending_signups() from 0030,
-- run by the Worker's hourly Cron Trigger. Checks which accounts it removes, which it keeps, that
-- the profile rows cascade so the email and number are free again, and that only the service
-- role can call it.
begin;

-- Expired: link sent 25 hours ago, never confirmed or used. Holds its number until released (0029).
select tests.create_user('pending-o@test.local', '{"role":"owner","first_name":"Pia","phone":"9000000181","business_name":"Pia PG","business_type":"individual"}') as id \gset p_
update auth.users set confirmation_sent_at = now() - interval '25 hours' where id = :'p_id';
select tests.expect_error('select tests.create_user(''pending-new@test.local'', ''{"first_name":"New","phone":"9000000181"}'')', '23505', 'pending sign-up holds its number');

-- Kept: link sent 23 hours ago (still inside the 24 hours).
select tests.create_user('recent@test.local', '{"first_name":"Rec","phone":"9000000182"}') as id \gset r_
update auth.users set confirmation_sent_at = now() - interval '23 hours' where id = :'r_id';

-- Kept: never sent a link (made by an admin, by SQL, or while confirmation was off).
select tests.create_user('nolink@test.local', '{"first_name":"Nol","phone":"9000000183"}') as id \gset nl_
update auth.users set created_at = now() - interval '30 days' where id = :'nl_id';

-- Kept: confirmed, signed in, invited, banned, soft-deleted (each one old enough otherwise).
select tests.create_user('confirmed@test.local', '{"first_name":"Con"}') as id \gset c_
update auth.users set confirmation_sent_at = now() - interval '3 days', email_confirmed_at = now() - interval '3 days' where id = :'c_id';
select tests.create_user('phoneok@test.local', '{"first_name":"Pho"}') as id \gset pc_
update auth.users set confirmation_sent_at = now() - interval '3 days', phone_confirmed_at = now() - interval '3 days' where id = :'pc_id';
select tests.create_user('signedin@test.local', '{"first_name":"Sig"}') as id \gset s_
update auth.users set confirmation_sent_at = now() - interval '3 days', last_sign_in_at = now() - interval '2 days' where id = :'s_id';
select tests.create_user('invited@test.local', '{"first_name":"Inv"}') as id \gset i_
update auth.users set confirmation_sent_at = now() - interval '3 days', invited_at = now() - interval '3 days' where id = :'i_id';
select tests.create_user('banned@test.local', '{"first_name":"Ban"}') as id \gset b_
update auth.users set confirmation_sent_at = now() - interval '3 days', banned_until = now() + interval '10 years' where id = :'b_id';
select tests.create_user('softdel@test.local', '{"first_name":"Del"}') as id \gset d_
update auth.users set confirmation_sent_at = now() - interval '3 days', deleted_at = now() - interval '1 day' where id = :'d_id';

-- Only the service role may call it: visitors and signed-in users cannot remove accounts.
select tests.anon();
select tests.expect_error('select public.release_expired_pending_signups()', '42501', 'anon cannot release');
select tests.logout();
select tests.login(:'c_id');
select tests.expect_error('select public.release_expired_pending_signups()', '42501', 'user cannot release');
select tests.logout();

select tests.service_role();
select public.release_expired_pending_signups() as released \gset
select tests.logout();
select tests.assert(:released = 1, 'exactly the one expired sign-up is released');

select tests.assert(not exists (select 1 from auth.users where id = :'p_id'), 'expired sign-up removed');
select tests.assert(not exists (select 1 from public.profiles where id = :'p_id'), 'its profile goes with it');
select tests.assert(not exists (select 1 from public.owner_profiles where user_id = :'p_id'), 'its owner profile goes with it');
select tests.assert(
  (select count(*) from auth.users where id in (:'r_id', :'nl_id', :'c_id', :'pc_id', :'s_id', :'i_id', :'b_id', :'d_id')) = 8,
  'recent, no-link, confirmed, signed-in, invited, banned and soft-deleted accounts are kept');

-- The number and the email are free again.
select tests.create_user('pending-new@test.local', '{"first_name":"New","phone":"9000000181"}') as id \gset n_
select tests.assert((select phone from public.profiles where id = :'n_id') = '9000000181', 'released number can be used by the new sign-up');
select tests.create_user('pending-o@test.local', '{"first_name":"Pia"}') as id \gset again_
select tests.assert((select email::text from public.profiles where id = :'again_id') = 'pending-o@test.local', 'released email can sign up again');

-- A resend moves confirmation_sent_at and restarts the 24 hours.
update auth.users set confirmation_sent_at = now() - interval '1 minute' where id = :'r_id';
update auth.users set created_at = now() - interval '5 days' where id = :'r_id';
select tests.assert(public.release_expired_pending_signups() = 0, 'a fresh resend keeps the account even when it was created long ago');

-- An expired account that something still references is skipped, not fatal for the batch.
select tests.create_user('stuck@test.local', '{"role":"owner","first_name":"Stu","phone":"9000000184","business_name":"Stu PG","business_type":"individual"}') as id \gset st_
select tests.create_user('gone@test.local', '{"first_name":"Gon","phone":"9000000185"}') as id \gset g_
update auth.users set confirmation_sent_at = now() - interval '2 days' where id in (:'st_id', :'g_id');
create table public.pending_ref (owner_id uuid references public.profiles (id) on delete restrict);
insert into public.pending_ref values (:'st_id');
select tests.assert(public.release_expired_pending_signups() = 1, 'referenced account skipped, the other one still released');
select tests.assert(exists (select 1 from auth.users where id = :'st_id'), 'referenced account kept');
select tests.assert(not exists (select 1 from auth.users where id = :'g_id'), 'unreferenced account released in the same run');

-- p_limit caps one run.
select tests.create_user('cap1@test.local', '{"first_name":"Ca"}') as id \gset k1_
select tests.create_user('cap2@test.local', '{"first_name":"Cb"}') as id \gset k2_
update auth.users set confirmation_sent_at = now() - interval '2 days' where id in (:'k1_id', :'k2_id');
delete from public.pending_ref;
select tests.assert(public.release_expired_pending_signups(1) = 1, 'limit 1 releases one');

rollback;
