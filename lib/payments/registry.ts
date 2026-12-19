import "server-only";

import { featureFlags } from "@/lib/config/server-env";
import { createAdminClient, isAdminClientConfigured } from "@/lib/supabase/admin";

import { cashfree } from "./gateways/cashfree";
import { paysharp } from "./gateways/paysharp";
import type { GatewayAdapter } from "./gateways/types";
import { zohoPayments } from "./gateways/zoho";
import { GATEWAYS, isGatewayId, type GatewayId } from "./types";

const adapters: Record<GatewayId, GatewayAdapter> = {
  paysharp,
  cashfree,
  zoho: zohoPayments,
};

export function getGateway(id: GatewayId): GatewayAdapter {
  return adapters[id];
}

export function isGatewayConfigured(id: GatewayId): boolean {
  return adapters[id].configured();
}

export function configuredGateways(): GatewayId[] {
  return GATEWAYS.filter((id) => adapters[id].configured());
}

/**
 * The admin's choice for new orders, read fresh (not from the 5-minute settings cache) so a
 * switch to a backup gateway takes effect on the next payment.
 */
export async function getActiveGatewayId(): Promise<GatewayId> {
  const { data, error } = await createAdminClient()
    .from("platform_settings")
    .select("payment_gateway")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw Object.assign(new Error("platform_settings read failed"), { code: error.code });
  return isGatewayId(data?.payment_gateway) ? data.payment_gateway : "paysharp";
}

/**
 * Payments are offered only when the feature flag is on, the server can write payment rows,
 * and at least one gateway is fully configured; a half-configured environment never shows a
 * broken checkout. The create action re-checks the admin's chosen gateway.
 */
export function paymentsAvailable(): boolean {
  return (
    featureFlags.paymentsEnabled && isAdminClientConfigured() && configuredGateways().length > 0
  );
}
