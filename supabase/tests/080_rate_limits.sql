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

-- purge_rate_limits() (daily Cron Trigger, issue #21): drops windows untouched for over a day,
-- keeps fresh ones, returns the count, and is service-role only.
select tests.service_role();
select public.consume_rate_limit('t:stale', 5, 60);
select public.consume_rate_limit('t:edge', 5, 60);
update public.rate_limits set updated_at = now() - interval '25 hours' where key = 't:stale';
update public.rate_limits set updated_at = now() - interval '23 hours' where key = 't:edge';
select tests.assert(public.purge_rate_limits() = 1, 'purge deletes only the window older than a day');
select tests.assert(
  not exists (select 1 from public.rate_limits where key = 't:stale'),
  'stale window is gone'
);
select tests.assert(
  (select count(*) from public.rate_limits where key in ('t:a', 't:b', 't:edge')) = 3,
  'windows touched within the day are kept'
);
select tests.assert(public.purge_rate_limits() = 0, 'second purge has nothing to delete');
select tests.logout();
select tests.login(:'u_id');
select tests.expect_error('select public.purge_rate_limits()', '42501', 'signed-in user calls purge_rate_limits');
select tests.logout();

rollback;
