import { createHmac } from "node:crypto";

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The webhook route with the database and the status check faked: authenticity first,
 * idempotency per (gateway, event id), and a webhook only ever triggers a re-check.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/config/server-env", () => ({
  serverEnv: {
    SUPABASE_SECRET_KEY: "sb_secret_test",
    PAYSHARP_API_BASE_URL: "https://sandbox.paysharp.test",
    PAYSHARP_API_TOKEN: "t",
    PAYSHARP_WEBHOOK_TOKEN: "ps_webhook_token_0123456789",
    CASHFREE_CLIENT_ID: "cf_id",
    CASHFREE_CLIENT_SECRET: "cf_secret",
    CASHFREE_ENVIRONMENT: "sandbox",
    ZOHO_PAYMENTS_API_BASE_URL: "https://payments.zoho.in/api/v1",
    ZOHO_ACCOUNTS_URL: "https://accounts.zoho.in",
  },
  featureFlags: { paymentsEnabled: true },
}));

const reconcilePayment = vi.fn();
const markRefunded = vi.fn();
vi.mock("@/lib/payments/reconcile", () => ({ reconcilePayment, markRefunded }));

type Op = { table: string; op: string; args: unknown[]; filters: Array<[string, unknown]> };
const ops: Op[] = [];
let insertError: { code: string } | null = null;
let paymentRow: Record<string, unknown> | null = null;

function builder(table: string) {
  const state: Op = { table, op: "select", args: [], filters: [] };
  const result = () => {
    ops.push(state);
    if (state.op === "insert") return { error: insertError };
    if (state.op === "select") return { data: paymentRow, error: null };
    return { error: null };
  };
  const chain: Record<string, unknown> = {
    insert: (...args: unknown[]) => Object.assign(state, { op: "insert", args }) && chain,
    update: (...args: unknown[]) => Object.assign(state, { op: "update", args }) && chain,
    delete: () => Object.assign(state, { op: "delete" }) && chain,
    select: () => chain,
    eq: (column: string, value: unknown) => (state.filters.push([column, value]), chain),
    in: (column: string, value: unknown) => (state.filters.push([column, value]), chain),
    maybeSingle: async () => result(),
    then: (resolve: (v: unknown) => void) => resolve(result()),
  };
  return chain;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: builder }),
  isAdminClientConfigured: () => true,
}));

const { POST } = await import("./route");

function call(gateway: string, body: string, headers: Record<string, string> = {}, query = "") {
  const request = new NextRequest(`https://site.test/api/payments/webhook/${gateway}${query}`, {
    method: "POST",
    body,
    headers,
  });
  return POST(request, { params: Promise.resolve({ gateway }) });
}

function cashfreeHeaders(body: string, extra: Record<string, string> = {}) {
  const ts = "1734340423138";
  return {
    "x-webhook-timestamp": ts,
    "x-webhook-signature": createHmac("sha256", "cf_secret")
      .update(ts + body)
      .digest("base64"),
    ...extra,
  };
}

beforeEach(() => {
  ops.length = 0;
  insertError = null;
  paymentRow = {
    id: "p1",
    gateway: "cashfree",
    gateway_order_id: "sr_1",
    status: "created",
    checkout: null,
  };
  reconcilePayment.mockReset().mockResolvedValue("paid");
  markRefunded.mockReset().mockResolvedValue(undefined);
});

describe("payments webhook route", () => {
  it("404s an unknown gateway and 503s one without keys", async () => {
    expect((await call("razorpay", "{}")).status).toBe(404);
    expect((await call("zoho", "{}")).status).toBe(503);
  });

  it("rejects bad signatures and bad tokens before touching the database", async () => {
    expect(
      (await call("cashfree", "{}", { "x-webhook-timestamp": "1", "x-webhook-signature": "AAAA" }))
        .status,
    ).toBe(400);
    expect((await call("paysharp", '{"orderId":"sr_1"}', {}, "?token=nope")).status).toBe(400);
    expect(ops).toHaveLength(0);
    expect(reconcilePayment).not.toHaveBeenCalled();
  });

  it("re-checks the order with the gateway instead of trusting the event", async () => {
    const body = JSON.stringify({
      type: "PAYMENT_SUCCESS_WEBHOOK",
      data: {
        order: { order_id: "sr_1" },
        payment: { cf_payment_id: 9, payment_status: "SUCCESS" },
      },
    });
    const response = await call(
      "cashfree",
      body,
      cashfreeHeaders(body, { "x-idempotency-key": "idem-1" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ code: 200, handled: "paid" });
    expect(reconcilePayment).toHaveBeenCalledWith(paymentRow, "9");
    const logged = ops.find((o) => o.table === "payment_events" && o.op === "insert");
    expect(logged?.args[0]).toMatchObject({
      gateway: "cashfree",
      event_id: "idem-1",
      gateway_order_id: "sr_1",
    });
  });

  it("acknowledges a replayed event without re-applying it", async () => {
    insertError = { code: "23505" };
    const body = JSON.stringify({
      type: "PAYMENT_SUCCESS_WEBHOOK",
      data: { order: { order_id: "sr_1" } },
    });
    const response = await call("cashfree", body, cashfreeHeaders(body));
    expect(await response.json()).toMatchObject({ duplicate: true });
    expect(reconcilePayment).not.toHaveBeenCalled();
  });

  it("forgets the event and asks for a retry when the check fails", async () => {
    reconcilePayment.mockRejectedValue(Object.assign(new Error("down"), { code: "upstream" }));
    const body = JSON.stringify({
      type: "PAYMENT_FAILED_WEBHOOK",
      data: { order: { order_id: "sr_1" } },
    });
    const response = await call("cashfree", body, cashfreeHeaders(body));
    expect(response.status).toBe(500);
    expect(ops.some((o) => o.table === "payment_events" && o.op === "delete")).toBe(true);
  });

  it("accepts Paysharp with the URL token and still only re-checks", async () => {
    paymentRow = {
      id: "p2",
      gateway: "paysharp",
      gateway_order_id: "sr_2",
      status: "created",
      checkout: null,
    };
    const response = await call(
      "paysharp",
      JSON.stringify({ orderId: "sr_2", status: "SUCCESS", paysharpReferenceNo: "PS9" }),
      {},
      "?token=ps_webhook_token_0123456789",
    );
    expect(await response.json()).toEqual({ code: 200, message: "success", handled: "paid" });
    expect(reconcilePayment).toHaveBeenCalledWith(paymentRow, "PS9");
  });

  it("marks a signed Cashfree refund, and ignores events for orders we do not know", async () => {
    paymentRow = { id: "p1", gateway_payment_id: "9" };
    const refund = JSON.stringify({
      type: "REFUND_STATUS_WEBHOOK",
      data: { refund: { order_id: "sr_1", refund_status: "SUCCESS" } },
    });
    expect(await (await call("cashfree", refund, cashfreeHeaders(refund))).json()).toMatchObject({
      handled: "refunded",
    });
    expect(markRefunded).toHaveBeenCalledWith("p1");

    paymentRow = null;
    const body = JSON.stringify({
      type: "PAYMENT_SUCCESS_WEBHOOK",
      data: { order: { order_id: "sr_unknown" } },
    });
    expect(await (await call("cashfree", body, cashfreeHeaders(body))).json()).toMatchObject({
      handled: "unknown_order",
    });
    expect(reconcilePayment).not.toHaveBeenCalled();
  });
});
