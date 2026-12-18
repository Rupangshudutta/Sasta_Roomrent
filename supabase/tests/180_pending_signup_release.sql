-- Releasing an unconfirmed sign-up (issue #24, features/auth/pending-signup.ts). The app removes
-- such an account with Supabase Auth's admin delete, which deletes its auth.users row. This
-- checks what that relies on: the profile rows cascade, so the email and number are free again.
begin;

select tests.create_user('pending-o@test.local', '{"role":"owner","first_name":"Pia","phone":"9000000181","business_name":"Pia PG","business_type":"individual"}') as id \gset p_
update auth.users set email_confirmed_at = null where id = :'p_id';

-- While it exists, it holds the number (0029).
select tests.expect_error('select tests.create_user(''pending-new@test.local'', ''{"first_name":"New","phone":"9000000181"}'')', '23505', 'pending sign-up holds its number');

delete from auth.users where id = :'p_id';
select tests.assert(not exists (select 1 from public.profiles where id = :'p_id'), 'profile goes with the auth user');
select tests.assert(not exists (select 1 from public.owner_profiles where user_id = :'p_id'), 'owner profile goes with it');

select tests.create_user('pending-new@test.local', '{"first_name":"New","phone":"9000000181"}') as id \gset n_
select tests.assert((select phone from public.profiles where id = :'n_id') = '9000000181', 'released number can be used by the new sign-up');
select tests.create_user('pending-o@test.local', '{"first_name":"Pia"}') as id \gset again_
select tests.assert((select email::text from public.profiles where id = :'again_id') = 'pending-o@test.local', 'released email can sign up again');

rollback;
