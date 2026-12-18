-- One account per email and per mobile number (0029, issue #30).
begin;

select tests.create_user('uniq-t@test.local', '{"first_name":"Uma","phone":"9000000081"}') as id \gset t_
select tests.create_user('uniq-o@test.local', '{"role":"owner","first_name":"Om","phone":"9000000082","business_name":"Om PG","business_type":"individual"}') as id \gset o_

-- Sign-up: a second auth user with a number already on a profile is rejected by the
-- handle_new_user() insert, whatever role it asks for (Supabase Auth rolls the user back).
select tests.expect_error('select tests.create_user(''uniq-t2@test.local'', ''{"first_name":"Copy","phone":"9000000081"}'')', '23505', 'tenant reuses a tenant number');
select tests.expect_error('select tests.create_user(''uniq-o2@test.local'', ''{"role":"owner","first_name":"Copy","phone":"9000000081"}'')', '23505', 'owner reuses a tenant number');
select tests.assert(not exists (select 1 from auth.users where email like 'uniq-%2@test.local'), 'rejected sign-ups leave no auth user');

-- Accounts without a number do not collide with each other.
select tests.create_user('uniq-n1@test.local', '{"first_name":"NoPhone"}') as id \gset n1_
select tests.create_user('uniq-n2@test.local', '{"first_name":"NoPhone"}') as id \gset n2_
select tests.assert((select count(*) from public.profiles where id in (:'n1_id', :'n2_id') and phone is null) = 2, 'many profiles may have no phone');

-- Profile edit: a user cannot take another account's number, but can keep or change their own.
select tests.login(:'t_id');
select tests.expect_error(format('update public.profiles set phone = ''9000000082'' where id = %L', :'t_id'), '23505', 'user copies another account''s number');
update public.profiles set phone = '9000000081', first_name = 'Uma K' where id = :'t_id';
update public.profiles set phone = '9000000083' where id = :'t_id';
select tests.assert((select phone from public.profiles where id = :'t_id') = '9000000083', 'user changes to a free number');
select tests.logout();

-- A number freed by a change (or by account deletion clearing it) can be used again.
select tests.create_user('uniq-t4@test.local', '{"first_name":"Next","phone":"9000000081"}') as id \gset t4_
select tests.assert((select phone from public.profiles where id = :'t4_id') = '9000000081', 'freed number is reusable');
update public.profiles set phone = null where id = :'t4_id';
select tests.create_user('uniq-t5@test.local', '{"first_name":"After","phone":"9000000081"}') as id \gset t5_
select tests.assert((select phone from public.profiles where id = :'t5_id') = '9000000081', 'cleared number is reusable');

-- Email copy is unique too, ignoring case (defence in depth behind Supabase Auth).
select tests.expect_error(format('update public.profiles set email = ''UNIQ-O@test.local'' where id = %L', :'t_id'), '23505', 'two profiles with one email');

-- Pre-check RPC: service role only.
select tests.anon();
select tests.expect_error('select public.phone_belongs_to_other_account(''9000000082'', ''x@test.local'')', '42501', 'anon calls phone pre-check');
select tests.logout();
select tests.login(:'t_id');
select tests.expect_error('select public.phone_belongs_to_other_account(''9000000082'', ''x@test.local'')', '42501', 'user calls phone pre-check');
select tests.logout();

select tests.service_role();
select tests.assert(public.phone_belongs_to_other_account('9000000082', 'someone@test.local'), 'number on another account is reported');
select tests.assert(not public.phone_belongs_to_other_account('9000000082', 'Uniq-O@Test.Local'), 'same email (same person signing up again) is not another account');
select tests.assert(not public.phone_belongs_to_other_account('9000000099', 'someone@test.local'), 'free number is not reported');
select tests.logout();

rollback;

