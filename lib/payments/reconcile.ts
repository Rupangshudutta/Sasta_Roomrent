import "server-only";

import { logger } from "@/lib/logging/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database.types";

import { getGateway } from "./registry";
import { checkoutHandleSchema, isGatewayId, type CheckoutHandle } from "./types";

type PaymentRow = Database["public"]["Tables"]["payments"]["Row"];
export type ReconcileRow = Pick<
  PaymentRow,
  "id" | "gateway" | "gateway_order_id" | "gateway_payment_id" | "status" | "checkout"
>;
export type ReconcileOutcome = PaymentRow["status"] | "duplicate_payment_needs_refund";

export function parseCheckout(value: Json | null): CheckoutHandle | null {
  const parsed = checkoutHandleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Brings one payment row in line with what its gateway reports. This is the ONLY place a
 * payment becomes paid or failed, and it always asks the gateway's API, so the browser's
 * "payment done" callback and webhooks (signed or not) can only trigger a check, never
 * decide the outcome. Every write is conditional on the current status, so concurrent calls
 * (poll + webhook) are safe and idempotent.
 */
export async function reconcilePayment(
  row: ReconcileRow,
  paymentRefHint: string | null = null,
): Promise<ReconcileOutcome> {
  if (!isGatewayId(row.gateway)) return row.status; // legacy Razorpay rows are history only
  if (row.status === "paid" || row.status === "refunded") return row.status;

  const status = await getGateway(row.gateway).fetchStatus({
    orderRef: row.gateway_order_id,
    checkout: parseCheckout(row.checkout),
    paymentRefHint,
  });
  const admin = createAdminClient();

  if (status.state === "paid") {
    const { data, error } = await admin
      .from("payments")
      .update({
        status: "paid",
        gateway_payment_id: status.paymentId,
        paid_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .in("status", ["created", "failed"])
      .select("status");
    if (error?.code === "23505") {
      // The booking already has a paid token, so this is a second charge for it. The money sits
      // with the gateway until someone refunds it: make it loud for the admin.
      logger.error("payments.duplicate_payment_needs_refund", {
        gateway: row.gateway,
        orderRef: row.gateway_order_id,
        paymentId: status.paymentId,
      });
      return "duplicate_payment_needs_refund";
    }
    if (error) throw Object.assign(new Error("payment update failed"), { code: error.code });
    return data && data.length > 0 ? "paid" : row.status;
  }

  if (status.state === "failed") {
    const { error } = await admin
      .from("payments")
      .update({
        status: "failed",
        failure_reason: status.reason.slice(0, 300),
        ...(status.paymentId ? { gateway_payment_id: status.paymentId } : {}),
      })
      .eq("id", row.id)
      .eq("status", "created");
    if (error) throw Object.assign(new Error("payment update failed"), { code: error.code });
    return "failed";
  }

  return row.status;
}

export async function markRefunded(rowId: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("payments")
    .update({ status: "refunded", refunded_at: new Date().toISOString() })
    .eq("id", rowId)
    .eq("status", "paid");
  if (error) throw Object.assign(new Error("refund update failed"), { code: error.code });
}
