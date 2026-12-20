-- After 0036 on existing data: the approved, unpaid reward moved into the wallet once; the
-- paid one stayed history only.
do $$
declare
  t uuid := (select id from public.profiles where email = 'upgrade-tenant@test.local');
begin
  if (select balance from public.wallets where user_id = t) is distinct from 50.00 then
    raise exception 'approved reward did not move into the wallet';
  end if;
  if (select count(*) from public.wallet_entries where user_id = t and kind = 'reward') <> 1 then
    raise exception 'expected exactly one reward line';
  end if;
  if exists (select 1 from public.wallets where user_id <> t) then
    raise exception 'wallets created for people with nothing to move';
  end if;
  if (select wallet_seeker_spend_cap from public.platform_settings where id = 1) <> 100 then
    raise exception 'seeker cap default';
  end if;
end;
$$;
