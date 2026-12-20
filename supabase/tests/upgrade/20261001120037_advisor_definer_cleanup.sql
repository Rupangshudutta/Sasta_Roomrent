-- After 0037 on existing data: the retired referral payout RPCs are gone, the payout history
-- they wrote stays, and the admin wallet totals run as SECURITY INVOKER.
do $$
begin
  if to_regprocedure('public.record_referral_payout(uuid, text)') is not null
     or to_regprocedure('public.admin_referral_balances(integer, integer)') is not null then
    raise exception 'retired referral RPCs still exist';
  end if;
  if (select count(*) from public.referral_payouts) <> 1 then
    raise exception 'old payout history changed';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.admin_wallet_totals()'::regprocedure) then
    raise exception 'admin_wallet_totals is still security definer';
  end if;
end;
$$;
