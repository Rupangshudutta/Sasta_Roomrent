import "server-only";

import { missingForCapability } from "@/lib/config/env";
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

export type PaymentSettings = { payments_enabled: boolean; payment_gateway: string };

/**
 * Payments are offered only when the admin's switch is on (Admin > Payments, migration 0039),
 * the server can write payment rows, and the chosen gateway has its keys; a half-configured
 * environment never shows a broken checkout. Pass the platform settings the page already has.
 */
export function paymentsAvailable(settings: PaymentSettings): boolean {
  return (
    settings.payments_enabled &&
    isAdminClientConfigured() &&
    isGatewayId(settings.payment_gateway) &&
    isGatewayConfigured(settings.payment_gateway)
  );
}

/**
 * The admin's switch and gateway, read fresh. Not from the settings cache: that cache lives in
 * each Worker isolate's memory, so an isolate that did not handle the switch would keep showing
 * the old state for up to ten minutes. Null when the database cannot be read.
 */
export async function readPaymentSettings(): Promise<PaymentSettings | null> {
  if (!isAdminClientConfigured()) return null;
  const { data, error } = await createAdminClient()
    .from("platform_settings")
    .select("payments_enabled, payment_gateway")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/**
 * Whether payments are offered right now (switch read fresh). Pages use it for the pay button
 * and the order action re-checks it, so switching payments off stops new orders at once.
 */
export async function paymentsAvailableNow(): Promise<boolean> {
  const settings = await readPaymentSettings();
  return settings ? paymentsAvailable(settings) : false;
}

/** Server variables a gateway still needs, by name (never value), for the admin page. */
export function missingGatewayKeys(id: GatewayId): string[] {
  return missingForCapability(id, process.env);
}
