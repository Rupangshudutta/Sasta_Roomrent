import "server-only";

import { serverEnv } from "@/lib/config/server-env";

import { requestJson, str } from "../http";
import { interpretPaysharpWebhook, mapPaysharpOrder, paysharpRefundSucceeded } from "../parse";
import { bodyEventId, tokensEqual } from "../signatures";
import type { GatewayAdapter } from "./types";

/**
 * Paysharp UPI (https://www.paysharp.in/developer/api/v1/upi/reference).
 * - Bearer token auth; sandbox and production have their own base URL and token.
 * - A phone gets a UPI intent link (opens GPay, PhonePe, …); a computer gets a QR code.
 * - Webhooks carry no signature in the public docs, so the webhook URL holds a secret token
 *   and the status we record always comes from GET /order/{orderId}.
 */
function base(): string {
  if (!serverEnv.PAYSHARP_API_BASE_URL) throw new Error("Paysharp is not configured.");
  return serverEnv.PAYSHARP_API_BASE_URL.replace(/\/+$/, "");
}

function headers(): Record<string, string> {
  return {
    "content-type": "application/json",
    authorization: `Bearer ${serverEnv.PAYSHARP_API_TOKEN ?? ""}`,
  };
}

/** Paysharp field limits: remarks 35, customerName 100, customerId 36. */
function clip(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

export const paysharp: GatewayAdapter = {
  id: "paysharp",

  configured: () =>
    Boolean(
      serverEnv.PAYSHARP_API_BASE_URL &&
      serverEnv.PAYSHARP_API_TOKEN &&
      serverEnv.PAYSHARP_WEBHOOK_TOKEN,
    ),

  async createOrder(input) {
    const path = input.device === "mobile" ? "/order/intent" : "/order/qrcode";
    const body = await requestJson("paysharp", `${base()}${path}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        orderId: input.orderRef,
        amount: input.amountInr,
        customerId: clip(input.customer.id.replaceAll("-", ""), 36),
        customerName: clip(input.customer.name, 100),
        customerMobileNo: input.customer.phone,
        ...(input.customer.email ? { customerEmail: clip(input.customer.email, 100) } : {}),
        remarks: clip(input.description, 35),
      }),
    });
    const data = (body.data ?? body) as Record<string, unknown>;
    if (input.device === "mobile") {
      const intentUrl = str(data, "intentUrl");
      if (!intentUrl?.startsWith("upi://")) throw new Error("Paysharp returned no UPI link.");
      return {
        kind: "paysharp_intent",
        intentUrl,
        gpayUrl: str(data, "gpayUrl"),
        phonepeUrl: str(data, "phonepeUrl"),
      };
    }
    const qrCode = str(data, "qrCode");
    if (!qrCode?.startsWith("data:image/")) throw new Error("Paysharp returned no QR code.");
    return { kind: "paysharp_qr", qrCode };
  },

  async fetchStatus({ orderRef }) {
    const body = await requestJson("paysharp", `${base()}/order/${encodeURIComponent(orderRef)}`, {
      method: "GET",
      headers: headers(),
    });
    return mapPaysharpOrder(body);
  },

  async confirmRefund(paymentRef) {
    const body = await requestJson(
      "paysharp",
      `${base()}/refunds/${encodeURIComponent(paymentRef)}`,
      {
        method: "GET",
        headers: headers(),
      },
    );
    return paysharpRefundSucceeded(body);
  },

  verifyWebhook({ url }) {
    const expected = serverEnv.PAYSHARP_WEBHOOK_TOKEN;
    return Boolean(expected) && tokensEqual(url.searchParams.get("token") ?? "", expected ?? "");
  },

  interpretWebhook(payload, rawBody) {
    return interpretPaysharpWebhook(payload, bodyEventId(rawBody));
  },
};

/**
 * POST /vpa/validate: does this UPI ID exist, and whose is it? Used to check an owner's
 * payout UPI ID before we rely on it. Sandbox only accepts Paysharp's pstest…@yesb IDs.
 */
export async function validateUpiId(vpa: string): Promise<{ valid: boolean; name: string | null }> {
  const body = await requestJson("paysharp", `${base()}/vpa/validate`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ customerVPA: vpa }),
  });
  const data = (body.data ?? body) as Record<string, unknown>;
  return { valid: data.isValid === true, name: str(data, "customerName") };
}
