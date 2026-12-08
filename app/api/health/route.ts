import { NextResponse } from "next/server";

import { buildCapabilityReport } from "@/lib/config/health";
import { featureFlags } from "@/lib/config/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Operational health endpoint.
 *
 * Reports which capabilities are configured (by env *name*, never value) and
 * pings the database through the anonymous client, so it also proves that the
 * public key, URL and RLS read policies work. Returns 503 when the core is
 * degraded so monitors and the post-deploy smoke test catch a broken deploy.
 *
 * `privilegedDatabase` pings once more with the secret key, because rate limiting and view
 * counting depend on it (service-role only RPCs, migration 0023) and an env var that is set
 * but wrong or rotated would otherwise look healthy. It does not affect `status`: the site
 * works without it, only those two features degrade.
 */
export const dynamic = "force-dynamic";

const DB_PING_TIMEOUT_MS = 3000;

type Ping = { ok: boolean; latencyMs: number; error?: string };
type PingResult = { error: { code?: string } | null; status: number };

/** Anonymous read of a public row: URL, public key and RLS read policies work. */
async function anonymousProbe(signal: AbortSignal): Promise<PingResult> {
  const supabase = await createClient();
  return supabase
    .from("platform_settings")
    .select("id")
    .eq("id", 1)
    .abortSignal(signal)
    .maybeSingle();
}

/**
 * Head-only count on rate_limits, which only service_role may read (no grant to anon or
 * authenticated). A key that is wrong but still accepted as anonymous fails here instead of
 * passing as it would on a public table. No row data is transferred.
 */
async function serviceRoleProbe(signal: AbortSignal): Promise<PingResult> {
  return createAdminClient()
    .from("rate_limits")
    .select("key", { head: true })
    .limit(1)
    .abortSignal(signal);
}

async function pingDatabase(probe: (signal: AbortSignal) => Promise<PingResult>): Promise<Ping> {
  const started = Date.now();
  try {
    // A health check must answer quickly even when the database is unreachable,
    // so the probe is bounded instead of waiting on network timeouts.
    const { error, status } = await probe(AbortSignal.timeout(DB_PING_TIMEOUT_MS));
    return {
      ok: !error,
      latencyMs: Date.now() - started,
      error: error ? error.code || `http_${status}` : undefined,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.name : "unknown",
    };
  }
}

export async function GET() {
  const capabilities = buildCapabilityReport(process.env);
  const notConfigured: Ping = { ok: false, latencyMs: 0, error: "not_configured" };
  const [database, privilegedDatabase] = await Promise.all([
    capabilities.database.ok ? pingDatabase(anonymousProbe) : notConfigured,
    capabilities.database.ok && capabilities.privilegedDatabase.ok
      ? pingDatabase(serviceRoleProbe)
      : notConfigured,
  ]);
  const coreOk = capabilities.database.ok && database.ok;

  return NextResponse.json(
    {
      status: coreOk ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      capabilities,
      database,
      privilegedDatabase,
      flags: { paymentsEnabled: featureFlags.paymentsEnabled },
      version: process.env.COMMIT_REF ?? "local",
    },
    { status: coreOk ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
