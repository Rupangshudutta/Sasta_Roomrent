import "server-only";

import { serverEnv } from "@/lib/config/server-env";

import { requestJson, str } from "../http";
import { interpretZohoWebhook, mapZohoPayment, mapZohoSession } from "../parse";
import { bodyEventId, verifyZohoWebhookSignature } from "../signatures";
import type { GatewayAdapter } from "./types";

/**
 * Zoho Payments, India data centre (https://www.zoho.com/in/payments/api/v1/).
 * - OAuth only: a refresh token (one-time consent by the account admin) is exchanged for an
 *   access token that lasts about an hour. The token is cached per Worker instance so we do
 *   not hit Zoho's token endpoint on every payment.
 * - POST /paymentsessions returns payments_session_id for the zpayments.js widget. A session
 *   lives at most 15 minutes, which the create action accounts for.
 * - Webhooks are signed: `X-Zoho-Webhook-Signature: t=..,v=..`, HMAC-SHA256 of `t.body`.
 */
type CachedToken = { value: string; expiresAt: number };
let cachedToken: CachedToken | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const form = new URLSearchParams({
    refresh_token: serverEnv.ZOHO_OAUTH_REFRESH_TOKEN ?? "",
    client_id: serverEnv.ZOHO_OAUTH_CLIENT_ID ?? "",
    client_secret: serverEnv.ZOHO_OAUTH_CLIENT_SECRET ?? "",
    grant_type: "refresh_token",
  });
  const body = await requestJson(
    "zoho",
    `${serverEnv.ZOHO_ACCOUNTS_URL.replace(/\/+$/, "")}/oauth/v2/token`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    },
  );
  const token = str(body, "access_token");
  if (!token) throw new Error(`Zoho token refresh failed (${str(body, "error") ?? "no token"})`);
  const expiresIn = Number(str(body, "expires_in") ?? 3600);
  cachedToken = { value: token, expiresAt: Date.now() + Math.max(60, expiresIn) * 1000 };
  return token;
}

async function zoho(method: "GET" | "POST", path: string, payload?: unknown) {
  const base = serverEnv.ZOHO_PAYMENTS_API_BASE_URL.replace(/\/+$/, "");
  const separator = path.includes("?") ? "&" : "?";
  const url = `${base}${path}${separator}account_id=${encodeURIComponent(serverEnv.ZOHO_PAYMENTS_ACCOUNT_ID ?? "")}`;
  return requestJson("zoho", url, {
    method,
    headers: {
      authorization: `Zoho-oauthtoken ${await accessToken()}`,
      "content-type": "application/json",
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

/** Zoho's session lifetime in seconds (its maximum). */
export const ZOHO_SESSION_SECONDS = 900;

export const zohoPayments: GatewayAdapter = {
  id: "zoho",

  configured: () =>
    Boolean(
      serverEnv.ZOHO_PAYMENTS_ACCOUNT_ID &&
      serverEnv.ZOHO_PAYMENTS_API_KEY &&
      serverEnv.ZOHO_OAUTH_CLIENT_ID &&
      serverEnv.ZOHO_OAUTH_CLIENT_SECRET &&
      serverEnv.ZOHO_OAUTH_REFRESH_TOKEN &&
      serverEnv.ZOHO_WEBHOOK_SIGNING_KEY,
    ),

  async createOrder(input) {
    const body = await zoho("POST", "/paymentsessions", {
      amount: input.amountInr,
      currency: "INR",
      description: input.description.slice(0, 500),
      reference_number: input.orderRef,
      expires_in: ZOHO_SESSION_SECONDS,
      // UPI only (QR or app intent), like every gateway on this platform.
      configurations: {
        allowed_payment_methods: ["upi"],
        payment_method_options: { upi: { allowed_payment_channels: ["qr", "intent"] } },
      },
    });
    const session = (body.payments_session ?? body) as Record<string, unknown>;
    const paymentsSessionId = str(session, "payments_session_id");
    if (!paymentsSessionId) throw new Error("Zoho Payments returned no payment session.");
    return { kind: "zoho", paymentsSessionId, createdAt: new Date().toISOString() };
  },

  async fetchStatus({ orderRef, checkout, paymentRefHint }) {
    if (paymentRefHint) {
      const status = mapZohoPayment(
        await zoho("GET", `/payments/${encodeURIComponent(paymentRefHint)}`),
        orderRef,
      );
      if (status.state !== "pending") return status;
    }
    if (checkout?.kind !== "zoho") return { state: "pending" };
    return mapZohoSession(
      await zoho("GET", `/paymentsessions/${encodeURIComponent(checkout.paymentsSessionId)}`),
    );
  },

  // Refund webhooks are signed, so there is nothing to re-confirm.
  confirmRefund: async () => true,

  verifyWebhook({ rawBody, headers }) {
    const key = serverEnv.ZOHO_WEBHOOK_SIGNING_KEY;
    if (!key) return false;
    return verifyZohoWebhookSignature(rawBody, headers.get("x-zoho-webhook-signature") ?? "", key);
  },

  interpretWebhook(payload, rawBody) {
    return interpretZohoWebhook(payload, bodyEventId(rawBody));
  },
};
