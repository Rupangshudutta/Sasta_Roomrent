import { NextResponse, type NextRequest } from "next/server";

import { serverEnv } from "@/lib/config/server-env";
import { logger } from "@/lib/logging/logger";
import { markRefunded, reconcilePayment } from "@/lib/payments/reconcile";
import { getGateway } from "@/lib/payments/registry";
import { isGatewayId, type GatewayId } from "@/lib/payments/types";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database.types";

/**
 * Payment webhooks, one URL per gateway: /api/payments/webhook/{paysharp|cashfree|zoho}.
 * Rules:
 * - Authenticate the RAW body before parsing (Cashfree and Zoho sign it; Paysharp does not,
 *   so its URL carries a secret token instead).
 * - A webhook never sets a status by itself. It names an order; reconcilePayment() asks the
 *   gateway's API what happened to it. A forged or replayed event can only cause a re-check.
 * - Idempotent: each event is recorded in payment_events by (gateway, event id); a replay
 *   returns 200 without re-applying.
 * - Answer 2xx once the request is authentic, even for ignored events, so the gateway stops
 *   retrying. Non-2xx only for bad signatures, misconfiguration, or a failure we want retried.
 */
export const dynamic = "force-dynamic";

const ACK = { code: 200, message: "success" } as const; // the body Paysharp expects

function ack(extra: Record<string, string | boolean>) {
  return NextResponse.json({ ...ACK, ...extra });
}

export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/payments/webhook/[gateway]">,
) {
  const { gateway: param } = await context.params;
  if (!isGatewayId(param)) return NextResponse.json({ error: "unknown gateway" }, { status: 404 });
  const gatewayId: GatewayId = param;
  const gateway = getGateway(gatewayId);
  if (!gateway.configured() || !serverEnv.SUPABASE_SECRET_KEY)
    return NextResponse.json({ error: "payments webhook not configured" }, { status: 503 });

  const rawBody = await request.text();
  if (!gateway.verifyWebhook({ rawBody, headers: request.headers, url: request.nextUrl })) {
    logger.error("payments.webhook invalid_signature", { gateway: gatewayId });
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  let payload: { [key: string]: Json | undefined };
  try {
    const parsed: Json = JSON.parse(rawBody);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
      return NextResponse.json({ error: "invalid json" }, { status: 400 });
    payload = parsed;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const instruction = gateway.interpretWebhook(payload, rawBody, request.headers);
  const admin = createAdminClient();

  // Record first; a duplicate (gateway, event id) means we processed it already.
  const { error: logError } = await admin.from("payment_events").insert({
    gateway: gatewayId,
    event_id: instruction.eventId,
    event_type: instruction.eventType.slice(0, 100),
    gateway_order_id: instruction.kind === "ignore" ? null : instruction.orderRef,
    gateway_payment_id: instruction.kind === "ignore" ? null : instruction.paymentRef,
    payload,
    outcome: instruction.kind,
  });
  if (logError?.code === "23505") return ack({ duplicate: true });
  if (logError) {
    logger.error("payments.webhook log_failed", { gateway: gatewayId, code: logError.code });
    return NextResponse.json({ error: "could not record event" }, { status: 500 });
  }

  const setOutcome = (outcome: string) =>
    admin
      .from("payment_events")
      .update({ outcome })
      .eq("gateway", gatewayId)
      .eq("event_id", instruction.eventId);

  try {
    if (instruction.kind === "payment") {
      const { data: row } = await admin
        .from("payments")
        .select(
          "id, booking_id, purpose, gateway, gateway_order_id, gateway_payment_id, status, checkout",
        )
        .eq("gateway", gatewayId)
        .eq("gateway_order_id", instruction.orderRef)
        .maybeSingle();
      if (!row) {
        await setOutcome("unknown_order");
        return ack({ handled: "unknown_order" });
      }
      const outcome = await reconcilePayment(row, instruction.paymentRef);
      await setOutcome(outcome);
      return ack({ handled: outcome });
    }

    if (instruction.kind === "refund") {
      let query = admin
        .from("payments")
        .select("id, gateway_payment_id")
        .eq("gateway", gatewayId)
        .eq("status", "paid");
      query = instruction.orderRef
        ? query.eq("gateway_order_id", instruction.orderRef)
        : query.eq("gateway_payment_id", instruction.paymentRef ?? "");
      const { data: row } = await query.maybeSingle();
      if (!row) {
        await setOutcome("unknown_payment");
        return ack({ handled: "unknown_payment" });
      }
      const confirmed =
        instruction.confirmed ||
        (row.gateway_payment_id ? await gateway.confirmRefund(row.gateway_payment_id) : false);
      if (!confirmed) {
        await setOutcome("refund_not_confirmed");
        return ack({ handled: "refund_not_confirmed" });
      }
      await markRefunded(row.id);
      await setOutcome("refunded");
      return ack({ handled: "refunded" });
    }
  } catch (error) {
    // Forget the event so the gateway's retry is processed instead of being taken for a
    // duplicate. Answering 2xx here would lose the status change for good.
    logger.error("payments.webhook apply_failed", {
      gateway: gatewayId,
      kind: instruction.kind,
      code: (error as { code?: string }).code ?? (error instanceof Error ? error.name : "unknown"),
    });
    await admin
      .from("payment_events")
      .delete()
      .eq("gateway", gatewayId)
      .eq("event_id", instruction.eventId);
    return NextResponse.json({ error: "could not apply event" }, { status: 500 });
  }

  return ack({ handled: "ignore" });
}

export function GET() {
  return NextResponse.json({ error: "method not allowed" }, { status: 405 });
}
