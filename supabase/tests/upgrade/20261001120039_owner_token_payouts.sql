-- After 0039 on existing data: payments start switched off, nothing is recorded as paid out,
-- and the earnings view and totals work on a database that already has accounts.
do $$
begin
  if (select payments_enabled from public.platform_settings where id = 1) then
    raise exception 'payments should start switched off';
  end if;
  if exists (select 1 from public.owner_token_payouts) then
    raise exception 'no payout should exist yet';
  end if;
  perform * from public.owner_token_earnings;
  perform * from public.owner_token_totals();
end;
$$;
