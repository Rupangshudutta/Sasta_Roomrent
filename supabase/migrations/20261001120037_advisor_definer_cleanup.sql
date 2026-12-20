-- 0037: Supabase Advisor follow-up on the Mumbai project (issue #56).
--
-- "Signed-In Users Can Execute SECURITY DEFINER Function" went from 9 (#40) to 20 with the
-- partner and wallet features. Each of the 20 checks its caller inside Postgres; three of them
-- do not need to exist as definer functions any more:
--
--   - record_referral_payout and admin_referral_balances were turned into stubs by 0036 (one
--     always raises, the other returns no rows). Approved rewards go into wallets now and no
--     app code calls either one, so both are dropped. referral_payouts stays as history.
--   - admin_wallet_totals only reads wallets, wallet_withdrawals and payments, which an admin
--     already reads through RLS. As SECURITY INVOKER it returns the same totals for an admin,
--     and the admin check inside still refuses everyone else with 42501 (as in 0035).
--
-- Safe on live: no table or data changes. The deployed code never calls the two dropped
-- functions, and admin_wallet_totals keeps its signature and result.
--
-- To reverse: re-create the two stubs from 20261001120036_wallet.sql (with their grants) and
--   alter function public.admin_wallet_totals() security definer;

drop function if exists public.record_referral_payout(uuid, text);
drop function if exists public.admin_referral_balances(integer, integer);

alter function public.admin_wallet_totals() security invoker;
