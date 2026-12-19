-- 0026: at most one open (created) booking-token order per booking.
begin;

select tests.create_user('ooo-t@test.local', '{"first_name":"Open","last_name":"Tenant","phone":"9000000041"}') as id \gset t_
select tests.create_user('ooo-o@test.local', '{"role":"owner","first_name":"Open","last_name":"Owner","phone":"9000000042"}') as id \gset o_
select id as id from public.cities where slug = 'hyderabad' \gset city_

insert into public.properties (owner_id, title, property_type, rent_amount, security_deposit, address_line1, locality, city_id, state, pincode, contact_phone, status, approved_at)
values (:'o_id', 'Kondapur room for open order test', 'single_room', 9000, 9000, '3 Lane', 'Kondapur', :'city_id', 'Telangana', '500084', '9000000042', 'approved', now())
returning id \gset p_

select tests.login(:'t_id');
insert into public.bookings (property_id, tenant_id, move_in_date, lease_months) values (:'p_id', :'t_id', current_date + 5, 3) returning id \gset b_
select tests.logout();
select tests.login(:'o_id');
update public.bookings set status = 'accepted' where id = :'b_id';
select tests.logout();

insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id)
values (:'b_id', :'t_id', :'o_id', 'booking_token', 499, 'paysharp', 'order_open1') returning id \gset pay1_

-- a second open order for the same booking is refused
select tests.expect_error(format($q$insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id) values (%L, %L, %L, 'booking_token', 499, 'paysharp', 'order_open2')$q$, :'b_id', :'t_id', :'o_id'), '23505', 'second open order');

-- once the first order has failed, a new order can be opened
update public.payments set status = 'failed' where id = :'pay1_id';
insert into public.payments (booking_id, payer_id, payee_id, purpose, amount, gateway, gateway_order_id)
values (:'b_id', :'t_id', :'o_id', 'booking_token', 499, 'paysharp', 'order_open3');
select tests.assert((select count(*) from public.payments where booking_id = :'b_id' and status = 'created') = 1, 'one open order after retry');

rollback;
