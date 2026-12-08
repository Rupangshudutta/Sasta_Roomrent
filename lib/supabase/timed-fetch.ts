import { logger } from "@/lib/logging/logger";

/**
 * Optional per-query timing for the server-side Supabase clients.
 *
 * With SUPABASE_TIMING_LOG=true (a plain Worker variable, off by default) every call logs one
 * line, e.g. {"event":"db.call","target":"rpc:search_listing_cards","status":200,"ms":312},
 * so Workers Logs can attribute a slow page to its queries and show before/after numbers
 * (docs/db-latency-advisor-plan.md, Phase 0). Only the path is logged: query strings carry
 * filters and search text and are never written.
 */
export function timedFetch(enabled: boolean): typeof fetch | undefined {
  if (!enabled) return undefined;
  return async (input, init) => {
    const started = Date.now();
    const response = await fetch(input, init);
    logger.info("db.call", {
      target: describeSupabaseTarget(input),
      status: response.status,
      ms: Date.now() - started,
    });
    return response;
  };
}

/** "rest:properties", "rpc:search_listing_cards", "auth:token", "storage:object" ... */
export function describeSupabaseTarget(input: RequestInfo | URL): string {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  let path: string;
  try {
    path = new URL(raw).pathname;
  } catch {
    return "unknown";
  }
  const rest = /^\/rest\/v1\/(rpc\/)?([^/]+)/.exec(path);
  if (rest) return `${rest[1] ? "rpc" : "rest"}:${rest[2]}`;
  const service = /^\/(auth|storage)\/v1\/([^/]+)/.exec(path);
  if (service) return `${service[1]}:${service[2]}`;
  return "other";
}
