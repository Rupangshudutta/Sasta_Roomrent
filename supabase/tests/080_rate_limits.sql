-- Rate limits: counter semantics, service-role only (0023), and no direct table access.
begin;

select tests.create_user('rl@test.local', '{"first_name":"Rate"}') as id \gset u_

-- the server (service_role) consumes; the third hit of a 2/window limit is denied
select tests.service_role();
select tests.assert(public.consume_rate_limit('t:a', 2, 60), 'first hit allowed');
select tests.assert(public.consume_rate_limit('t:a', 2, 60), 'second hit allowed');
select tests.assert(not public.consume_rate_limit('t:a', 2, 60), 'third hit denied');
select tests.assert(public.consume_rate_limit('t:b', 2, 60), 'other key unaffected');
select tests.expect_error('select public.consume_rate_limit(''t:c'', 0, 60)', '22023', 'invalid limit rejected');
select tests.logout();

-- the API roles can neither call it nor touch the table
select tests.anon();
select tests.expect_error('select public.consume_rate_limit(''t:a'', 2, 60)', '42501', 'anon calls consume_rate_limit');
select tests.expect_error('select * from public.rate_limits', '42501', 'anon reads rate_limits');
select tests.logout();
select tests.login(:'u_id');
select tests.expect_error('select public.consume_rate_limit(''t:a'', 2, 60)', '42501', 'signed-in user calls consume_rate_limit');
select tests.expect_error('delete from public.rate_limits', '42501', 'user deletes rate_limits');
select tests.logout();

-- an expired window resets the counter
update public.rate_limits set window_start = now() - interval '2 minutes' where key = 't:a';
select tests.service_role();
select tests.assert(public.consume_rate_limit('t:a', 2, 60), 'window reset allows again');
select tests.logout();

rollback;
