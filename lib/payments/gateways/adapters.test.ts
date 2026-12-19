import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The adapters against a stubbed fetch: request shapes as the gateways document them, and the
 * status each gateway answer maps to. No network, no keys.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/config/server-env", () => ({
  serverEnv: {
    PAYSHARP_API_BASE_URL: "https://sandbox.paysharp.test/api/v1/",
    PAYSHARP_API_TOKEN: "ps_token",
    PAYSHARP_WEBHOOK_TOKEN: "ps_webhook_token_0123456789",
    CASHFREE_CLIENT_ID: "cf_id",
    CASHFREE_CLIENT_SECRET: "cf_secret",
    CASHFREE_ENVIRONMENT: "sandbox",
    ZOHO_PAYMENTS_ACCOUNT_ID: "23137556",
    ZOHO_PAYMENTS_API_KEY: "zk",
    ZOHO_OAUTH_CLIENT_ID: "zc",
    ZOHO_OAUTH_CLIENT_SECRET: "zs",
    ZOHO_OAUTH_REFRESH_TOKEN: "zr",
    ZOHO_WEBHOOK_SIGNING_KEY: "zw",
    ZOHO_PAYMENTS_API_BASE_URL: "https://payments.zoho.in/api/v1",
    ZOHO_ACCOUNTS_URL: "https://accounts.zoho.in",
  },
}));

const { paysharp, validateUpiId } = await import("./paysharp");
const { cashfree } = await import("./cashfree");
const { zohoPayments } = await import("./zoho");

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];
let answers: Array<{ status?: number; body: unknown }> = [];

beforeEach(() => {
  calls = [];
  answers = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = typeof init.body === "string" ? init.body : null;
      calls.push({
        url,
        method: init.method ?? "GET",
        headers: init.headers as Record<string, string>,
        body: body && body.startsWith("{") ? JSON.parse(body) : body,
      });
      const answer = answers.shift() ?? { body: {} };
      return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const input = {
  orderRef: "sr_0123456789abcdef0123456789abcdef",
  amountInr: 499,
  description: "Booking token · A very long listing title that Paysharp would cut",
  customer: {
    id: "8135c3dc-43fb-48f3-ab7f-4fd1754e30f4",
    name: "Rupa Das",
    email: "rupa@example.com",
    phone: "9876543210",
  },
  notifyUrl: "https://site.test/api/payments/webhook/cashfree",
  returnUrl: "https://site.test/dashboard/bookings/b1",
};

describe("paysharp adapter", () => {
  it("opens a UPI intent on phones and a QR code on computers", async () => {
    answers.push({
      body: {
        code: 200,
        data: { intentUrl: "upi://pay?pa=x", gpayUrl: "tez://upi/pay?pa=x", phonepeUrl: null },
      },
    });
    await expect(paysharp.createOrder({ ...input, device: "mobile" })).resolves.toEqual({
      kind: "paysharp_intent",
      intentUrl: "upi://pay?pa=x",
      gpayUrl: "tez://upi/pay?pa=x",
      phonepeUrl: null,
    });
    expect(calls[0]?.url).toBe("https://sandbox.paysharp.test/api/v1/order/intent");
    expect(calls[0]?.headers.authorization).toBe("Bearer ps_token");
    expect(calls[0]?.body).toMatchObject({
      orderId: input.orderRef,
      amount: 499,
      customerId: "8135c3dc43fb48f3ab7f4fd1754e30f4",
      customerMobileNo: "9876543210",
    });
    expect((calls[0]?.body as { remarks: string }).remarks.length).toBeLessThanOrEqual(35);

    answers.push({ body: { data: { qrCode: "data:image/png;base64,AAAA" } } });
    await expect(paysharp.createOrder({ ...input, device: "desktop" })).resolves.toEqual({
      kind: "paysharp_qr",
      qrCode: "data:image/png;base64,AAAA",
    });
    expect(calls[1]?.url).toMatch(/\/order\/qrcode$/);
  });

  it("refuses a link that is not a UPI link", async () => {
    answers.push({ body: { data: { intentUrl: "https://evil.test" } } });
    await expect(paysharp.createOrder({ ...input, device: "mobile" })).rejects.toThrow(/UPI link/);
  });

  it("reads order status and surfaces HTTP errors with the gateway code", async () => {
    answers.push({ body: { data: { status: "SUCCESS", paysharpReferenceNo: "PSR1" } } });
    await expect(
      paysharp.fetchStatus({ orderRef: input.orderRef, checkout: null, paymentRefHint: null }),
    ).resolves.toEqual({
      state: "paid",
      paymentId: "PSR1",
    });
    answers.push({
      status: 400,
      body: { code: 400, errorCode: 6500, message: "Bank server not available" },
    });
    await expect(
      paysharp.fetchStatus({ orderRef: input.orderRef, checkout: null, paymentRefHint: null }),
    ).rejects.toMatchObject({ status: 400, gatewayCode: "6500" });
  });

  it("checks webhook tokens and UPI IDs", async () => {
    const headers = new Headers();
    expect(
      paysharp.verifyWebhook({
        rawBody: "{}",
        headers,
        url: new URL("https://s.test/x?token=ps_webhook_token_0123456789"),
      }),
    ).toBe(true);
    expect(
      paysharp.verifyWebhook({
        rawBody: "{}",
        headers,
        url: new URL("https://s.test/x?token=wrong"),
      }),
    ).toBe(false);
    expect(
      paysharp.verifyWebhook({ rawBody: "{}", headers, url: new URL("https://s.test/x") }),
    ).toBe(false);
    answers.push({
      body: { data: { isValid: true, customerVPA: "pstest2@yesb", customerName: "PS TEST" } },
    });
    await expect(validateUpiId("pstest2@yesb")).resolves.toEqual({ valid: true, name: "PS TEST" });
    expect(calls.at(-1)?.body).toEqual({ customerVPA: "pstest2@yesb" });
  });
});

describe("cashfree adapter", () => {
  it("creates an order on the sandbox with the pinned API version", async () => {
    answers.push({
      body: {
        cf_order_id: "1",
        order_id: input.orderRef,
        payment_session_id: "session_abc",
        order_status: "ACTIVE",
      },
    });
    await expect(cashfree.createOrder({ ...input, device: "desktop" })).resolves.toEqual({
      kind: "cashfree",
      paymentSessionId: "session_abc",
      environment: "sandbox",
    });
    expect(calls[0]?.url).toBe("https://sandbox.cashfree.com/pg/orders");
    expect(calls[0]?.headers).toMatchObject({
      "x-api-version": "2025-01-01",
      "x-client-id": "cf_id",
      "x-client-secret": "cf_secret",
    });
    expect(calls[0]?.body).toMatchObject({
      order_id: input.orderRef,
      order_amount: 499,
      order_currency: "INR",
      customer_details: {
        customer_id: "8135c3dc43fb48f3ab7f4fd1754e30f4",
        customer_phone: "9876543210",
      },
      order_meta: {
        notify_url: input.notifyUrl,
        return_url: input.returnUrl,
        payment_methods: "upi",
      },
    });
  });

  it("asks for the payments list only once the order is no longer active", async () => {
    answers.push({ body: { order_status: "ACTIVE" } });
    await expect(
      cashfree.fetchStatus({ orderRef: input.orderRef, checkout: null, paymentRefHint: null }),
    ).resolves.toEqual({
      state: "pending",
    });
    expect(calls).toHaveLength(1);
    answers.push(
      { body: { order_status: "PAID", order_id: input.orderRef } },
      { body: [{ cf_payment_id: 555, payment_status: "SUCCESS" }] },
    );
    await expect(
      cashfree.fetchStatus({ orderRef: input.orderRef, checkout: null, paymentRefHint: null }),
    ).resolves.toEqual({
      state: "paid",
      paymentId: "555",
    });
    expect(calls.at(-1)?.url).toBe(
      `https://sandbox.cashfree.com/pg/orders/${input.orderRef}/payments`,
    );
  });
});

describe("zoho adapter", () => {
  it("refreshes the OAuth token once and creates a session", async () => {
    answers.push(
      { body: { access_token: "at_1", expires_in: 3600 } },
      {
        status: 201,
        body: { code: 0, payments_session: { payments_session_id: "2000000012001" } },
      },
    );
    const handle = await zohoPayments.createOrder({ ...input, device: "desktop" });
    expect(handle).toMatchObject({ kind: "zoho", paymentsSessionId: "2000000012001" });
    expect(calls[0]?.url).toBe("https://accounts.zoho.in/oauth/v2/token");
    expect(String(calls[0]?.body)).toContain("grant_type=refresh_token");
    expect(calls[1]?.url).toBe(
      "https://payments.zoho.in/api/v1/paymentsessions?account_id=23137556",
    );
    expect(calls[1]?.headers.authorization).toBe("Zoho-oauthtoken at_1");
    expect(calls[1]?.body).toMatchObject({
      amount: 499,
      currency: "INR",
      reference_number: input.orderRef,
      configurations: { allowed_payment_methods: ["upi"] },
    });

    // The cached token is reused for the status check.
    answers.push({
      body: {
        payments_session: {
          status: "succeeded",
          payments: [{ payment_id: "77", status: "succeeded" }],
        },
      },
    });
    await expect(
      zohoPayments.fetchStatus({
        orderRef: input.orderRef,
        checkout: handle,
        paymentRefHint: null,
      }),
    ).resolves.toEqual({
      state: "paid",
      paymentId: "77",
    });
    expect(calls).toHaveLength(3);
    expect(calls[2]?.url).toBe(
      "https://payments.zoho.in/api/v1/paymentsessions/2000000012001?account_id=23137556",
    );
  });
});
