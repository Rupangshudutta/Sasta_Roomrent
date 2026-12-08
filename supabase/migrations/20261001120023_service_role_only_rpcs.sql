-- 0023: consume_rate_limit() and increment_property_view() become service-role only.
--
-- Why: both are SECURITY DEFINER and were executable by anon and authenticated, so anyone
-- could call them through /rest/v1/rpc: write junk counter rows, pre-burn a victim's
-- rate-limit key (keys are scope:sha256(ip), so guessable for a known IP) or inflate a
-- listing's view count. The Security Advisor lists them as "Public/Signed-in can execute
-- SECURITY DEFINER function" (4 warnings).
--
-- The app now calls both through the service-role client (lib/security/rate-limit.ts,
-- features/favorites/actions.ts recordListingViewAction), after its own checks.
--
-- ORDER MATTERS: apply this only after the Worker has SUPABASE_SECRET_KEY (Cloudflare →
-- Settings → Variables and Secrets, type Secret). Without it the app falls back to the
-- signed-in/anon client, these calls fail with 42501, rate limiting fails open and views
-- stop counting. The db-migrate workflow checks /api/health for this before pushing.

revoke execute on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.increment_property_view(uuid) from public, anon, authenticated;

grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
grant execute on function public.increment_property_view(uuid) to service_role;
