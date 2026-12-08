import "server-only";

import { createHash } from "node:crypto";

import { headers } from "next/headers";

import { logger } from "@/lib/logging/logger";
import { createServiceRpcClient } from "@/lib/supabase/service-rpc";

import type { RateLimitRule } from "./rate-limit.rules";

/**
 * Fixed-window rate limiting backed by the consume_rate_limit() RPC.
 *
 * Why in Postgres: serverless instances (Workers isolates) are stateless, so an in-memory counter
 * would reset on every cold start and differ per instance. Supabase is already
 * the one shared store we have; a single upsert per request is cheap at our
 * scale and needs no Redis. (Cloudflare's rate-limit binding only supports 10 s / 60 s
 * periods; our windows are 10 minutes to 24 hours.)
 *
 * The RPC is service-role only (migration 0023), so nobody can call it through the public
 * API to burn someone else's key; the server calls it with the secret key.
 *
 * Fail-open: if the RPC errors (network, misconfig) the request proceeds and we
 * log it. Locking every user out because a counter is unavailable is a worse
 * outcome than briefly losing abuse protection; the auth provider has its own
 * limits underneath ours.
 */
export { rateLimitRules, type RateLimitRule } from "./rate-limit.rules";

/**
 * Client IP as seen by Cloudflare (`cf-connecting-ip`, always set at the edge), falling back to
 * the standard proxy header for local `next start` runs.
 */
export async function clientIdentifier(): Promise<string> {
  const h = await headers();
  const ip =
    h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return ip;
}

/**
 * Returns true when the caller may proceed. `subject` defaults to the hashed
 * client IP; pass a user id for per-account limits. Keys stored in the DB are
 * `scope:sha256(subject)` so no raw IP is ever persisted.
 */
export async function checkRateLimit(rule: RateLimitRule, subject?: string): Promise<boolean> {
  const who = subject ?? (await clientIdentifier());
  const key = `${rule.scope}:${createHash("sha256").update(who).digest("hex").slice(0, 32)}`;
  const supabase = await createServiceRpcClient();
  const { data, error, status } = await supabase.rpc("consume_rate_limit", {
    p_key: key,
    p_limit: rule.limit,
    p_window_seconds: rule.windowSeconds,
  });
  if (error) {
    // 42501 = the RPC is service-role only (0023) but SUPABASE_SECRET_KEY is missing; 401/403 =
    // the key is wrong or rotated. Either misconfiguration silently disables rate limiting, so
    // log it as an error rather than a transient warning.
    const misconfigured = error.code === "42501" || status === 401 || status === 403;
    const log = misconfigured ? logger.error : logger.warn;
    log("rate_limit.unavailable", { scope: rule.scope, code: error.code, status });
    return true;
  }
  if (data === false) logger.warn("rate_limit.exceeded", { scope: rule.scope });
  return data !== false;
}

export const rateLimitedMessage = "Too many attempts. Please wait a few minutes and try again.";
