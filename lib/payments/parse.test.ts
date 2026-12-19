import { describe, expect, it } from "vitest";

import {
  interpretCashfreeWebhook,
  interpretPaysharpWebhook,
  interpretZohoWebhook,
  mapCashfreeOrder,
  mapPaysharpOrder,
  mapZohoPayment,
  mapZohoSession,
  paysharpRefundSucceeded,
} from "./parse";
import { checkoutHandleSchema, newOrderReference } from "./types";

describe("Paysharp", () => {
  it("maps order statuses", () => {
    expect(mapPaysharpOrder({ data: { status: "SUCCESS", paysharpReferenceNo: "PS1" } })).toEqual({
      state: "paid",
      paymentId: "PS1",
    });
    expect(mapPaysharpOrder({ data: { status: "PENDING" } })).toEqual({ state: "pending" });
    expect(mapPaysharpOrder({ data: { status: "ON PROGRESS" } })).toEqual({ state: "pending" });
    expect(
      mapPaysharpOrder({ data: { status: "FAILED", failureReason: "Declined" } }),
    ).toMatchObject({
      state: "failed",
      reason: "Declined",
    });
    expect(mapPaysharpOrder({ data: { status: "EXPIRED" } })).toMatchObject({ state: "failed" });
    // SUCCESS without a reference cannot be recorded, so it stays pending until it has one.
    expect(mapPaysharpOrder({ data: { status: "SUCCESS" } })).toEqual({ state: "pending" });
  });

  it("treats a refund as done only when the full amount succeeded", () => {
    expect(
      paysharpRefundSucceeded({
        data: {
          originalTransactionAmount: 499,
          refunds: [{ status: "SUCCESS", refundType: "FULL" }],
        },
      }),
    ).toBe(true);
    expect(
      paysharpRefundSucceeded({
        data: {
          originalTransactionAmount: 499,
          refunds: [{ status: "SUCCESS", refundType: "PARTIAL", refundAmount: 100 }],
        },
      }),
    ).toBe(false);
    expect(
      paysharpRefundSucceeded({
        data: {
          originalTransactionAmount: 499,
          refunds: [
            { status: "SUCCESS", refundType: "PARTIAL", refundAmount: 400 },
            { status: "SUCCESS", refundType: "PARTIAL", refundAmount: 99 },
          ],
        },
      }),
    ).toBe(true);
    expect(
      paysharpRefundSucceeded({ data: { refunds: [{ status: "PENDING", refundType: "FULL" }] } }),
    ).toBe(false);
  });

  it("reads payment and refund webhooks, never trusting refunds unconfirmed", () => {
    expect(
      interpretPaysharpWebhook(
        { orderId: "sr_1", status: "SUCCESS", paysharpReferenceNo: "PS1" },
        "e1",
      ),
    ).toEqual({
      kind: "payment",
      eventId: "e1",
      eventType: "payment.success",
      orderRef: "sr_1",
      paymentRef: "PS1",
    });
    expect(
      interpretPaysharpWebhook(
        { refundProduct: "UPI", paysharpReferenceNo: "PS1", status: "SUCCESS" },
        "e2",
      ),
    ).toMatchObject({ kind: "refund", paymentRef: "PS1", confirmed: false });
    expect(interpretPaysharpWebhook({ status: "SUCCESS" }, "e3").kind).toBe("ignore");
  });
});

describe("Cashfree", () => {
  it("maps orders using the payments list for the payment id", () => {
    expect(
      mapCashfreeOrder({ order_id: "sr_1", order_status: "PAID" }, [
        { cf_payment_id: 9001, payment_status: "FAILED" },
        { cf_payment_id: 9002, payment_status: "SUCCESS" },
      ]),
    ).toEqual({ state: "paid", paymentId: "9002" });
    expect(mapCashfreeOrder({ order_status: "ACTIVE" }, [])).toEqual({ state: "pending" });
    expect(
      mapCashfreeOrder({ order_status: "EXPIRED" }, [
        { cf_payment_id: 1, payment_status: "FAILED", payment_message: "Bank declined" },
      ]),
    ).toEqual({ state: "failed", paymentId: "1", reason: "Bank declined" });
  });

  it("reads payment and refund webhooks", () => {
    expect(
      interpretCashfreeWebhook(
        {
          type: "PAYMENT_SUCCESS_WEBHOOK",
          data: { order: { order_id: "sr_1" }, payment: { cf_payment_id: 77 } },
        },
        "idem-1",
      ),
    ).toEqual({
      kind: "payment",
      eventId: "idem-1",
      eventType: "PAYMENT_SUCCESS_WEBHOOK",
      orderRef: "sr_1",
      paymentRef: "77",
    });
    expect(
      interpretCashfreeWebhook(
        {
          type: "REFUND_STATUS_WEBHOOK",
          data: { refund: { order_id: "sr_1", refund_status: "SUCCESS" } },
        },
        "idem-2",
      ),
    ).toMatchObject({ kind: "refund", orderRef: "sr_1", confirmed: true });
    expect(
      interpretCashfreeWebhook(
        {
          type: "REFUND_STATUS_WEBHOOK",
          data: { refund: { order_id: "sr_1", refund_status: "PENDING" } },
        },
        "x",
      ).kind,
    ).toBe("ignore");
    expect(interpretCashfreeWebhook({ type: "SETTLEMENT_WEBHOOK" }, "x").kind).toBe("ignore");
  });
});

describe("Zoho Payments", () => {
  it("maps sessions: any succeeded attempt means paid", () => {
    expect(
      mapZohoSession({
        payments_session: {
          status: "succeeded",
          payments: [
            { payment_id: "1", status: "failed" },
            { payment_id: "2", status: "succeeded" },
          ],
        },
      }),
    ).toEqual({ state: "paid", paymentId: "2" });
    expect(mapZohoSession({ payments_session: { status: "created", payments: [] } })).toEqual({
      state: "pending",
    });
    expect(
      mapZohoSession({
        payments_session: { status: "expired", payments: [{ payment_id: "3", status: "failed" }] },
      }),
    ).toMatchObject({
      state: "failed",
      paymentId: "3",
    });
  });

  it("accepts a looked-up payment only when it belongs to this order", () => {
    expect(
      mapZohoPayment(
        { payment: { payment_id: "5", status: "succeeded", reference_number: "sr_1" } },
        "sr_1",
      ),
    ).toEqual({
      state: "paid",
      paymentId: "5",
    });
    expect(
      mapZohoPayment(
        { payment: { payment_id: "5", status: "succeeded", reference_number: "sr_other" } },
        "sr_1",
      ),
    ).toEqual({
      state: "pending",
    });
  });

  it("reads the documented webhook payloads", () => {
    expect(
      interpretZohoWebhook(
        {
          event_id: 1987000003853347,
          event_id_str: "1987000003853347",
          event_type: "payment.succeeded",
          event_object: {
            payment: { payment_id: "1987000000724207", reference_number: "sr_1", amount: "200.00" },
          },
        },
        "fallback",
      ),
    ).toEqual({
      kind: "payment",
      eventId: "1987000003853347",
      eventType: "payment.succeeded",
      orderRef: "sr_1",
      paymentRef: "1987000000724207",
    });
    expect(
      interpretZohoWebhook(
        {
          event_type: "refund.succeeded",
          event_object: { refund: { payment_id: "170000000721021" } },
        },
        "fb",
      ),
    ).toMatchObject({
      kind: "refund",
      eventId: "fb",
      paymentRef: "170000000721021",
      confirmed: true,
    });
    expect(interpretZohoWebhook({ event_type: "payment_link.paid" }, "fb").kind).toBe("ignore");
  });
});

describe("order references and stored checkouts", () => {
  it("fits every gateway's order id rules", () => {
    const ref = newOrderReference();
    expect(ref).toMatch(/^sr_[0-9a-f]{32}$/);
    expect(ref.length).toBeLessThanOrEqual(36);
  });
  it("only accepts checkout handles of the known shapes", () => {
    expect(
      checkoutHandleSchema.safeParse({
        kind: "paysharp_intent",
        intentUrl: "upi://pay?pa=x",
        gpayUrl: null,
        phonepeUrl: null,
      }).success,
    ).toBe(true);
    expect(
      checkoutHandleSchema.safeParse({
        kind: "paysharp_intent",
        intentUrl: "https://evil.test",
        gpayUrl: null,
        phonepeUrl: null,
      }).success,
    ).toBe(false);
    expect(
      checkoutHandleSchema.safeParse({ kind: "paysharp_qr", qrCode: "javascript:alert(1)" })
        .success,
    ).toBe(false);
  });
});
