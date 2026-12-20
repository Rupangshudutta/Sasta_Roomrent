-- 0034: Listing Partners, referral codes, leads, rewards and payouts (issue #42).
begin;

select id as id from public.cities where slug = 'hyderabad' \gset city_

-- People: a room seeker who refers, a partner (approved later), a second partner, an admin.
select tests.create_user('ref-t@test.local', '{"first_name":"Ria","last_name":"Seeker","phone":"9000000201"}') as id \gset t_
select tests.create_user('ref-p@test.local', '{"role":"partner","first_name":"Paresh","last_name":"Partner","phone":"9000000202","work_area":"Madhapur"}') as id \gset p_
select tests.create_user('ref-p2@test.local', '{"role":"partner","first_name":"Pooja","last_name":"Partner","phone":"9000000203"}') as id \gset p2_
select tests.create_user('ref-adm@test.local', '{"role":"admin","first_name":"Admin"}') as id \gset adm_
update public.profiles set role = 'admin' where id = :'adm_id';

-- 1. Codes and roles at sign-up
select tests.assert((select role from public.profiles where id = :'adm_id') = 'admin', 'admin set by hand');
select tests.assert(not exists (select 1 from public.profiles where deleted_at is null and referral_code is null),
  'every live account has a code, existing ones included');
select tests.assert((select referral_code ~ '^SR-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$' from public.profiles where id = :'t_id'),
  'code format');
select tests.assert((select role from public.profiles where id = :'p_id') = 'partner', 'partner role from sign-up');
select tests.assert((select status = 'pending' and work_area = 'Madhapur' from public.partner_profiles where user_id = :'p_id'),
  'partner starts pending with work area');
select tests.create_user('ref-x@test.local', '{"role":"admin","first_name":"Sneaky","phone":"9000000204"}') as id \gset x_
select tests.assert((select role from public.profiles where id = :'x_id') = 'tenant', 'admin is never taken from sign-up');

select referral_code as code from public.profiles where id = :'t_id' \gset t_
select referral_code as code from public.profiles where id = :'p_id' \gset p_
select referral_code as code from public.profiles where id = :'p2_id' \gset p2_
select referral_code as code from public.profiles where id = :'adm_id' \gset adm_

-- Owner A signs up with the seeker's code typed in lower case.
select tests.create_user('ref-oa@test.local', json_build_object('role','owner','first_name','Asha','last_name','Owner','phone','9000000211','referral_code', lower(:'t_code'))::jsonb) as id \gset oa_
select tests.assert((select referred_by = :'t_id' and referred_at is not null from public.profiles where id = :'oa_id'), 'code links the referrer');
-- An unknown code and an admin's code are ignored, never fail the sign-up.
select tests.create_user('ref-ob@test.local', '{"role":"owner","first_name":"Bina","phone":"9000000212","referral_code":"SR-ZZZZZZ"}') as id \gset ob_
select tests.assert((select referred_by is null from public.profiles where id = :'ob_id'), 'unknown code ignored');
select tests.create_user('ref-oc@test.local', json_build_object('role','owner','first_name','Chetan','phone','9000000213','referral_code', :'adm_code')::jsonb) as id \gset oc_
select tests.assert((select referred_by is null from public.profiles where id = :'oc_id'), 'admin code ignored');

select tests.assert(public.referral_code_exists(:'t_code') and not public.referral_code_exists('SR-ZZZZZZ')
  and not public.referral_code_exists(:'adm_code'), 'code check');
select tests.assert(not has_function_privilege('anon', 'public.referral_code_exists(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.referral_code_exists(text)', 'execute'), 'code check is server only');

-- Codes and referrers are fixed: no column grant for users, and the trigger stops everyone else.
select tests.login(:'oa_id');
select tests.expect_error(format($q$update public.profiles set referred_by = %L where id = %L$q$, :'p_id', :'oa_id'), '42501', 'user changes referrer');
select tests.expect_error(format($q$update public.profiles set referral_code = 'SR-AAAAAA' where id = %L$q$, :'oa_id'), '42501', 'user changes code');
select tests.logout();
select tests.expect_error(format($q$update public.profiles set referred_by = %L where id = %L$q$, :'p_id', :'oa_id'), '42501', 'server changes referrer');
select tests.expect_error(format($q$update public.profiles set referred_by = %L where id = %L$q$, :'ob_id', :'ob_id'), null, 'self referral');

-- Codes are private to their owner (and admins) like the rest of the profile.
select tests.login(:'oa_id');
select tests.assert((select count(*) from public.profiles where referral_code = :'t_code') = 0, 'cannot look up other people by code');
select tests.logout();

-- 2. Leads
select tests.login(:'p_id');
select tests.expect_error(format($q$insert into public.referral_leads (partner_id, owner_name, owner_phone) values (%L, 'Dev Owner', '9000000221')$q$, :'p_id'), '42501', 'pending partner adds lead');
select tests.logout();
select tests.login(:'t_id');
select tests.expect_error(format($q$insert into public.referral_leads (partner_id, owner_name, owner_phone) values (%L, 'Dev Owner', '9000000221')$q$, :'t_id'), '42501', 'room seeker adds lead');
select tests.expect_error($q$select public.review_partner((select id from public.profiles where email = 'ref-p@test.local'), 'approved')$q$, '42501', 'non-admin approves partner');
select tests.logout();

select tests.login(:'adm_id');
select public.review_partner(:'p_id', 'approved', null);
select public.review_partner(:'p2_id', 'approved', null);
select tests.logout();
select tests.assert((select status = 'approved' and reviewed_by = :'adm_id' from public.partner_profiles where user_id = :'p_id'), 'admin approves partner');
select tests.assert(exists (select 1 from public.notifications where user_id = :'p_id' and title like 'Your partner account is approved%'), 'partner told');

select tests.login(:'p_id');
insert into public.referral_leads (partner_id, owner_name, owner_phone, area) values (:'p_id', 'Dev Owner', '9000000221', 'Kondapur') returning id \gset lead_
insert into public.referral_leads (partner_id, owner_name, owner_phone) values (:'p_id', 'Esha Owner', '9000000222');
select tests.expect_error(format($q$insert into public.referral_leads (partner_id, owner_name, owner_phone) values (%L, 'Me Myself', '9000000202')$q$, :'p_id'), '23514', 'own number as lead');
select tests.expect_error(format($q$insert into public.referral_leads (partner_id, owner_name, owner_phone) values (%L, 'Asha', '9000000211')$q$, :'p_id'), '23514', 'number already has an account');
select tests.expect_error(format($q$insert into public.referral_leads (partner_id, owner_name, owner_phone) values (%L, 'Someone', '9000000231')$q$, :'p2_id'), '42501', 'lead in another partner''s name');
select tests.expect_error(format($q$insert into public.referral_leads (partner_id, owner_name, owner_phone, status) values (%L, 'Faked', '9000000232', 'joined')$q$, :'p_id'), '42501', 'partner sets lead status');
select tests.assert((select count(*) from public.referral_leads) = 2, 'partner sees own leads');
select tests.logout();
select tests.login(:'p2_id');
select tests.expect_error(format($q$insert into public.referral_leads (partner_id, owner_name, owner_phone) values (%L, 'Dev Again', '9000000221')$q$, :'p2_id'), '23505', 'second partner claims same number');
select tests.assert((select count(*) from public.referral_leads) = 0, 'partner cannot see other partners'' leads');
select tests.logout();

-- 3. Rewards
-- Owner A (referred by the seeker): a pending listing earns nothing, approval earns once.
insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status)
values (:'oa_id', 'Madhapur single room near metro', 'single_room', 9000, 9000, '4 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000211', 'pending')
returning id \gset prop_a_
select tests.assert(not exists (select 1 from public.referral_rewards where referred_owner_id = :'oa_id'), 'pending listing earns nothing');
update public.properties set status = 'approved', approved_at = now() where id = :'prop_a_id';
select tests.assert((select referrer_id = :'t_id' and amount = 50 and status = 'pending' and source = 'code' and property_id = :'prop_a_id'
  from public.referral_rewards where referred_owner_id = :'oa_id'), 'first approval creates a 50 reward for the code owner');
select tests.assert((select owner_label from public.referral_rewards where referred_owner_id = :'oa_id') = 'Asha O.', 'owner shown as first name and initial');
select tests.assert(exists (select 1 from public.notifications where user_id = :'t_id' and title = 'You earned a referral reward'), 'referrer told');
insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'oa_id', 'Madhapur second room near metro', 'single_room', 9500, 9500, '4 Lane', 'Madhapur', :'city_id', 'Telangana', '500081', '9000000211', 'approved', now());
update public.properties set status = 'inactive' where id = :'prop_a_id';
update public.properties set status = 'approved' where id = :'prop_a_id';
select tests.assert((select count(*) from public.referral_rewards where referred_owner_id = :'oa_id') = 1, 'an owner earns once');

-- Owner D signs up without a code but with the number on the partner's lead: lead credit.
-- (Everything here runs in one transaction, so now() is the same; date the lead back a day.)
update public.referral_leads set created_at = now() - interval '1 day' where id = :'lead_id';
select tests.create_user('ref-od@test.local', '{"role":"owner","first_name":"Dev","last_name":"Owner","phone":"9000000221"}') as id \gset od_
insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'od_id', 'Kondapur PG for working women', 'pg', 7000, 7000, '2 Lane', 'Kondapur', :'city_id', 'Telangana', '500084', '9000000221', 'approved', now());
select tests.assert((select referrer_id = :'p_id' and source = 'lead' and lead_id = :'lead_id' from public.referral_rewards where referred_owner_id = :'od_id'),
  'auto-approved listing of a lead owner credits the partner');
select tests.assert((select status = 'joined' and matched_owner_id = :'od_id' from public.referral_leads where id = :'lead_id'), 'lead marked joined');

-- A lead added after the owner joined does not count (copying new owners' numbers).
select tests.create_user('ref-og@test.local', '{"role":"owner","first_name":"Gita","phone":"9000000241"}') as id \gset og_
update public.profiles set phone = null where id = :'og_id';
select tests.login(:'p2_id');
insert into public.referral_leads (partner_id, owner_name, owner_phone) values (:'p2_id', 'Gita', '9000000241');
select tests.logout();
update public.profiles set phone = '9000000241', created_at = now() - interval '2 days' where id = :'og_id';
update public.referral_leads set created_at = now() - interval '1 day' where owner_phone = '9000000241';
insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'og_id', 'Gachibowli flat for families', 'flat', 15000, 30000, '9 Road', 'Gachibowli', :'city_id', 'Telangana', '500032', '9000000241', 'approved', now());
select tests.assert(not exists (select 1 from public.referral_rewards where referred_owner_id = :'og_id'), 'late lead earns nothing');

-- A suspended partner's code earns nothing.
select tests.create_user('ref-oh@test.local', json_build_object('role','owner','first_name','Hari','phone','9000000251','referral_code', :'p2_code')::jsonb) as id \gset oh_
select tests.login(:'adm_id');
select public.review_partner(:'p2_id', 'suspended', 'Fake leads');
select tests.logout();
insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'oh_id', 'Hitech city room with balcony', 'single_room', 8000, 8000, '1 Road', 'Hitech City', :'city_id', 'Telangana', '500081', '9000000251', 'approved', now());
select tests.assert(not exists (select 1 from public.referral_rewards where referred_owner_id = :'oh_id'), 'suspended partner earns nothing');

-- Nobody writes rewards or payouts through the API; each sees only their own.
select tests.login(:'t_id');
select tests.expect_error(format($q$insert into public.referral_rewards (referrer_id, referred_owner_id, source, amount) values (%L, %L, 'code', 50)$q$, :'t_id', :'ob_id'), '42501', 'user writes a reward');
select tests.expect_error(format($q$update public.referral_rewards set status = 'approved' where referrer_id = %L$q$, :'t_id'), '42501', 'user approves own reward');
select tests.assert((select count(*) from public.referral_rewards) = 1, 'seeker sees own reward only');
select tests.assert((select pending_amount = 50 and approved_amount = 0 and owners_referred = 1 from public.my_referral_totals()), 'own totals');
select tests.expect_error(format($q$select public.review_referral_reward((select id from public.referral_rewards limit 1), true)$q$), '42501', 'user reviews reward');
select tests.logout();
select tests.login(:'p2_id');
select tests.assert((select count(*) from public.referral_rewards) = 0, 'other people''s rewards hidden');
select tests.logout();

-- Settings: only admins change the amount and the minimum.
select tests.login(:'t_id');
update public.platform_settings set referral_reward_amount = 5000 where id = 1;
select tests.logout();
select tests.assert((select referral_reward_amount from public.platform_settings where id = 1) = 50, 'user cannot change reward amount');

-- 4. Review and payout. Minimum 500 by default; the seeker has one 50 reward.
select id as id from public.referral_rewards where referred_owner_id = :'oa_id' \gset rw_a_
select id as id from public.referral_rewards where referred_owner_id = :'od_id' \gset rw_d_
select tests.login(:'adm_id');
select tests.expect_error(format('select public.review_referral_reward(%L, false, null)', :'rw_d_id'), '23514', 'reject without reason');
select public.review_referral_reward(:'rw_a_id', true, null);
select tests.expect_error(format('select public.review_referral_reward(%L, true, null)', :'rw_a_id'), '23514', 'approve twice');
select tests.assert(not exists (select 1 from public.admin_referral_balances()), 'below minimum is not ready to pay');
select tests.expect_error(format($q$select public.record_referral_payout(%L, 'UTR123456')$q$, :'t_id'), '23514', 'payout without details');
select tests.logout();

insert into public.owner_payout_accounts (owner_id, method, account_holder_name, upi_vpa) values (:'t_id', 'upi', 'Ria Seeker', 'ria.seeker@okaxis');
select tests.login(:'adm_id');
select tests.expect_error(format($q$select public.record_referral_payout(%L, 'UTR123456')$q$, :'t_id'), '23514', 'payout below minimum');
update public.platform_settings set referral_min_payout = 50 where id = 1;
select tests.assert((select approved_amount = 50 and has_payout_details from public.admin_referral_balances() where recipient_id = :'t_id'), 'ready to pay at the minimum');
select tests.expect_error(format($q$select public.record_referral_payout(%L, 'x')$q$, :'t_id'), '23514', 'payout without reference');
select public.record_referral_payout(:'t_id', 'UTR123456') as id \gset pay_
select tests.expect_error(format($q$select public.record_referral_payout(%L, 'UTR999999')$q$, :'t_id'), '23514', 'nothing left to pay twice');
select tests.expect_error(format('select public.review_referral_reward(%L, false, %L)', :'rw_a_id', 'changed mind'), '23514', 'paid reward cannot be rejected');
select public.review_referral_reward(:'rw_d_id', false, 'Owner was already talking to us');
select tests.logout();
select tests.assert((select amount = 50 and reward_count = 1 and destination = 'UPI ria.seeker@okaxis' and paid_by = :'adm_id'
  from public.referral_payouts where id = :'pay_id'), 'payout recorded with masked destination');
select tests.assert((select status = 'paid' and payout_id = :'pay_id' from public.referral_rewards where id = :'rw_a_id'), 'reward marked paid');
select tests.assert((select status = 'rejected' and review_note is not null from public.referral_rewards where id = :'rw_d_id'), 'reward rejected with reason');
select tests.assert(exists (select 1 from public.audit_log where action = 'referral.payout' and entity_id = :'pay_id'), 'payout audited');
select tests.login(:'t_id');
select tests.assert((select paid_amount = 50 from public.my_referral_totals()), 'paid total');
select tests.assert((select count(*) from public.referral_payouts) = 1, 'seeker sees own payout');
select tests.logout();
select tests.login(:'p_id');
select tests.assert((select count(*) from public.referral_payouts) = 0, 'others'' payouts hidden');
select tests.logout();

-- Leads: admin marks contacted or rejected; a joined lead stays joined.
select tests.login(:'adm_id');
select tests.expect_error(format($q$select public.update_referral_lead(%L, 'contacted', null)$q$, :'lead_id'), 'P0002', 'joined lead stays joined');
select tests.logout();

-- 5. Admin makes someone a partner directly: approved at once.
select tests.login(:'adm_id');
select public.set_user_role(:'ob_id', 'partner');
select tests.logout();
select tests.assert((select status = 'approved' from public.partner_profiles where user_id = :'ob_id'), 'admin-made partner is approved');

-- 6. Account deletion: leads (other people's numbers) go, the code goes, unpaid rewards end.
select tests.login(:'p_id');
insert into public.referral_leads (partner_id, owner_name, owner_phone) values (:'p_id', 'Ira Owner', '9000000261');
select tests.logout();
update public.referral_rewards set status = 'pending' where id = :'rw_d_id';
update public.profiles set deleted_at = now(), phone = null, email = null, is_active = false where id = :'p_id';
select tests.assert(not exists (select 1 from public.referral_leads where partner_id = :'p_id'), 'deleted partner''s leads removed');
select tests.assert((select referral_code is null from public.profiles where id = :'p_id'), 'deleted account loses its code');
select tests.assert((select status = 'rejected' from public.referral_rewards where id = :'rw_d_id'), 'unpaid reward ends with the account');
select tests.assert(not public.referral_code_exists(:'p_code'), 'deleted code no longer valid');

rollback;
