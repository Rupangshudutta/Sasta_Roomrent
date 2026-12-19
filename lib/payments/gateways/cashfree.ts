import "server-only";

import { serverEnv } from "@/lib/config/server-env";

import { requestJson, requestJsonArray, str } from "../http";
import { interpretCashfreeWebhook, mapCashfreeOrder } from "../parse";
import { bodyEventId, verifyCashfreeSignature } from "../signatures";
import type { GatewayAdapter } from "./types";

/**
 * Cashfree Payments PG (https://www.cashfree.com/docs/api-reference/payments/latest/orders/create).
 * - POST /pg/orders returns a payment_session_id that the browser hands to Cashfree's JS SDK.
 * - Webhooks are signed: base64 HMAC-SHA256 of timestamp + raw body with the client secret.
 * - The API version is pinned so a Cashfree default change cannot alter payload shapes.
 */
const API_VERSION = "2025-01-01";

function base(): string {
  return serverEnv.CASHFREE_ENVIRONMENT === "production"
    ? "https://api.cashfree.com/pg"
    : "https://sandbox.cashfree.com/pg";
}

function headers(): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-api-version": API_VERSION,
    "x-client-id": serverEnv.CASHFREE_CLIENT_ID ?? "",
    "x-client-secret": serverEnv.CASHFREE_CLIENT_SECRET ?? "",
  };
}

export const cashfree: GatewayAdapter = {
  id: "cashfree",

  configured: () => Boolean(serverEnv.CASHFREE_CLIENT_ID && serverEnv.CASHFREE_CLIENT_SECRET),

  async createOrder(input) {
    const body = await requestJson("cashfree", `${base()}/orders`, {
      method: "POST",
      headers: { ...headers(), "x-idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({
        order_id: input.orderRef,
        order_amount: input.amountInr,
        order_currency: "INR",
        order_note: input.description.slice(0, 200),
        customer_details: {
          customer_id: input.customer.id.replaceAll("-", ""),
          customer_phone: input.customer.phone,
          customer_name: input.customer.name.slice(0, 100),
          ...(input.customer.email ? { customer_email: input.customer.email } : {}),
        },
        // UPI only: the platform takes booking tokens by UPI and nothing else.
        order_meta: {
          notify_url: input.notifyUrl,
          return_url: input.returnUrl,
          payment_methods: "upi",
        },
      }),
    });
    const paymentSessionId = str(body, "payment_session_id");
    if (!paymentSessionId) throw new Error("Cashfree returned no payment session.");
    return { kind: "cashfree", paymentSessionId, environment: serverEnv.CASHFREE_ENVIRONMENT };
  },

  async fetchStatus({ orderRef }) {
    const url = `${base()}/orders/${encodeURIComponent(orderRef)}`;
    const order = await requestJson("cashfree", url, { method: "GET", headers: headers() });
    const status = (str(order, "order_status") ?? "").toUpperCase();
    if (status === "ACTIVE") return { state: "pending" };
    // The payments list gives the payment id (paid) or the failure message (expired).
    const payments = await requestJsonArray("cashfree", `${url}/payments`, {
      method: "GET",
      headers: headers(),
    });
    return mapCashfreeOrder(order, payments);
  },

  // Refund webhooks are signed, so there is nothing to re-confirm.
  confirmRefund: async () => true,

  verifyWebhook({ rawBody, headers: h }) {
    const secret = serverEnv.CASHFREE_CLIENT_SECRET;
    if (!secret) return false;
    return verifyCashfreeSignature(
      rawBody,
      h.get("x-webhook-timestamp") ?? "",
      h.get("x-webhook-signature") ?? "",
      secret,
    );
  },

  interpretWebhook(payload, rawBody, h) {
    return interpretCashfreeWebhook(payload, h.get("x-idempotency-key") ?? bodyEventId(rawBody));
  },
};
