import { arr, obj, str } from "./http";
import type { GatewayStatus, WebhookInstruction } from "./types";

/**
 * Pure mappings from gateway payloads to our model, kept apart from the network code so
 * they can be unit tested against the documented payloads.
 *
 * Webhooks only tell us WHICH order to look at. The state we record always comes from a
 * fresh call to the gateway's status API (see lib/payments/reconcile.ts), so a replayed or
 * forged event cannot mark anything paid.
 */
type Json = Record<string, unknown>;

// --- Paysharp ---------------------------------------------------------------

/** GET /order/{orderId}: SUCCESS, PENDING, ON PROGRESS, FAILED, EXPIRED. */
export function mapPaysharpOrder(body: Json): GatewayStatus {
  const data = obj(body, "data") ?? body;
  const status = (str(data, "status") ?? "").toUpperCase();
  const reference = str(data, "paysharpReferenceNo");
  if (status === "SUCCESS" && reference) return { state: "paid", paymentId: reference };
  if (status === "FAILED" || status === "EXPIRED")
    return {
      state: "failed",
      paymentId: reference,
      reason:
        str(data, "failureReason") ??
        (status === "EXPIRED" ? "Payment request expired" : "Payment failed"),
    };
  return { state: "pending" };
}

/** GET /refunds/{paysharpReferenceNo}: true when a refund of the full amount succeeded. */
export function paysharpRefundSucceeded(body: Json): boolean {
  const data = obj(body, "data") ?? body;
  const original = Number(str(data, "originalTransactionAmount") ?? NaN);
  let refunded = 0;
  for (const refund of arr(data, "refunds")) {
    if ((str(refund, "status") ?? "").toUpperCase() !== "SUCCESS") continue;
    if ((str(refund, "refundType") ?? "").toUpperCase() === "FULL") return true;
    refunded += Number(str(refund, "refundAmount") ?? 0);
  }
  return Number.isFinite(original) && original > 0 && refunded >= original;
}

/** Paysharp payment and refund webhooks (unsigned; the refund one carries refundProduct). */
export function interpretPaysharpWebhook(payload: Json, eventId: string): WebhookInstruction {
  const isRefund =
    str(payload, "refundProduct") !== null || str(payload, "refundPaysharpReferenceNo") !== null;
  const orderRef = str(payload, "orderId");
  const paymentRef = str(payload, "paysharpReferenceNo");
  if (isRefund) {
    const eventType = `refund.${(str(payload, "status") ?? "unknown").toLowerCase()}`;
    if (!paymentRef)
      return { kind: "ignore", eventId, eventType, reason: "refund without reference" };
    return { kind: "refund", eventId, eventType, orderRef, paymentRef, confirmed: false };
  }
  const eventType = `payment.${(str(payload, "status") ?? "unknown").toLowerCase()}`;
  if (!orderRef) return { kind: "ignore", eventId, eventType, reason: "missing orderId" };
  return { kind: "payment", eventId, eventType, orderRef, paymentRef };
}

// --- Cashfree ---------------------------------------------------------------

/** GET /orders/{id} plus GET /orders/{id}/payments. */
export function mapCashfreeOrder(order: Json, payments: Json[]): GatewayStatus {
  const status = (str(order, "order_status") ?? "").toUpperCase();
  if (status === "PAID") {
    const success = payments.find(
      (p) => (str(p, "payment_status") ?? "").toUpperCase() === "SUCCESS",
    );
    const paymentId = success ? str(success, "cf_payment_id") : null;
    // PAID without a visible successful payment should not happen; record the order id
    // rather than leaving a captured payment unrecorded.
    return {
      state: "paid",
      paymentId: paymentId ?? `order:${str(order, "order_id") ?? "unknown"}`,
    };
  }
  if (status === "EXPIRED" || status === "TERMINATED") {
    const lastFailed = payments.find(
      (p) => (str(p, "payment_status") ?? "").toUpperCase() === "FAILED",
    );
    return {
      state: "failed",
      paymentId: lastFailed ? str(lastFailed, "cf_payment_id") : null,
      reason:
        (lastFailed ? str(lastFailed, "payment_message") : null) ??
        (status === "EXPIRED" ? "Order expired" : "Order closed"),
    };
  }
  return { state: "pending" };
}

/** Cashfree webhooks: PAYMENT_*_WEBHOOK and REFUND_STATUS_WEBHOOK (signature checked first). */
export function interpretCashfreeWebhook(payload: Json, eventId: string): WebhookInstruction {
  const eventType = str(payload, "type") ?? "unknown";
  const data = obj(payload, "data");
  switch (eventType) {
    case "PAYMENT_SUCCESS_WEBHOOK":
    case "PAYMENT_FAILED_WEBHOOK":
    case "PAYMENT_USER_DROPPED_WEBHOOK": {
      const orderRef = str(obj(data, "order"), "order_id");
      if (!orderRef) return { kind: "ignore", eventId, eventType, reason: "missing order_id" };
      return {
        kind: "payment",
        eventId,
        eventType,
        orderRef,
        paymentRef: str(obj(data, "payment"), "cf_payment_id"),
      };
    }
    case "REFUND_STATUS_WEBHOOK": {
      const refund = obj(data, "refund");
      if ((str(refund, "refund_status") ?? "").toUpperCase() !== "SUCCESS")
        return { kind: "ignore", eventId, eventType, reason: "refund not successful" };
      const orderRef = str(refund, "order_id");
      if (!orderRef) return { kind: "ignore", eventId, eventType, reason: "missing order_id" };
      return {
        kind: "refund",
        eventId,
        eventType,
        orderRef,
        paymentRef: str(refund, "cf_payment_id"),
        confirmed: true,
      };
    }
    default:
      return { kind: "ignore", eventId, eventType, reason: `unhandled event ${eventType}` };
  }
}

// --- Zoho Payments ----------------------------------------------------------

/** GET /paymentsessions/{id}: paid when any attempt succeeded. */
export function mapZohoSession(body: Json): GatewayStatus {
  const session = obj(body, "payments_session") ?? body;
  const payments = arr(session, "payments");
  const success = payments.find((p) =>
    ["succeeded", "partially_refunded", "refunded"].includes(
      (str(p, "status") ?? "").toLowerCase(),
    ),
  );
  const successId = success ? str(success, "payment_id") : null;
  if (successId) return { state: "paid", paymentId: successId };
  const status = (str(session, "status") ?? "").toLowerCase();
  if (status === "expired" || status === "failed" || status === "canceled") {
    const last = payments.at(-1);
    return {
      state: "failed",
      paymentId: last ? str(last, "payment_id") : null,
      reason: `Payment session ${status}`,
    };
  }
  return { state: "pending" };
}

/** GET /payments/{payment_id}, used when a webhook names the payment. */
export function mapZohoPayment(body: Json, expectedReference: string): GatewayStatus {
  const payment = obj(body, "payment") ?? body;
  const paymentId = str(payment, "payment_id");
  // The payment must belong to this order; a payment id from another order is ignored.
  if (!paymentId || str(payment, "reference_number") !== expectedReference)
    return { state: "pending" };
  const status = (str(payment, "status") ?? "").toLowerCase();
  if (["succeeded", "partially_refunded", "refunded"].includes(status))
    return { state: "paid", paymentId };
  if (status === "failed" || status === "blocked")
    return { state: "failed", paymentId, reason: str(payment, "failure_code") ?? "Payment failed" };
  return { state: "pending" };
}

/** Zoho webhooks: payment.succeeded / payment.failed / refund.succeeded (signature checked first). */
export function interpretZohoWebhook(payload: Json, fallbackEventId: string): WebhookInstruction {
  const eventId = str(payload, "event_id_str") ?? str(payload, "event_id") ?? fallbackEventId;
  const eventType = str(payload, "event_type") ?? "unknown";
  const eventObject = obj(payload, "event_object");
  switch (eventType) {
    case "payment.succeeded":
    case "payment.failed": {
      const payment = obj(eventObject, "payment");
      const orderRef = str(payment, "reference_number");
      if (!orderRef)
        return { kind: "ignore", eventId, eventType, reason: "missing reference_number" };
      return {
        kind: "payment",
        eventId,
        eventType,
        orderRef,
        paymentRef: str(payment, "payment_id"),
      };
    }
    case "refund.succeeded": {
      const paymentRef = str(obj(eventObject, "refund"), "payment_id");
      if (!paymentRef) return { kind: "ignore", eventId, eventType, reason: "missing payment_id" };
      return { kind: "refund", eventId, eventType, orderRef: null, paymentRef, confirmed: true };
    }
    default:
      return { kind: "ignore", eventId, eventType, reason: `unhandled event ${eventType}` };
  }
}
