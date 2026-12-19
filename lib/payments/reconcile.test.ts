import { beforeEach, describe, expect, it, vi } from "vitest";

/** The only code that changes a payment's status: conditional writes from the gateway's answer. */
vi.mock("server-only", () => ({}));
const fetchStatus = vi.fn();
vi.mock("./registry", () => ({ getGateway: () => ({ fetchStatus }) }));

const updates: Array<{ values: Record<string, unknown>; filters: Array<[string, unknown]> }> = [];
let updateResult: { data?: unknown; error: { code: string } | null } = {
  data: [{ status: "paid" }],
  error: null,
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      update: (values: Record<string, unknown>) => {
        const entry = { values, filters: [] as Array<[string, unknown]> };
        updates.push(entry);
        const chain = {
          eq: (c: string, v: unknown) => (entry.filters.push([c, v]), chain),
          in: (c: string, v: unknown) => (entry.filters.push([c, v]), chain),
          neq: (c: string, v: unknown) => (entry.filters.push([`not.${c}`, v]), chain),
          select: () => chain,
          then: (resolve: (v: unknown) => void) => resolve(updateResult),
        };
        return chain;
      },
    }),
  }),
}));
const logError = vi.fn();
vi.mock("@/lib/logging/logger", () => ({
  logger: { error: logError, warn: vi.fn(), info: vi.fn() },
}));

const { reconcilePayment } = await import("./reconcile");

const row = {
  id: "p1",
  booking_id: "b1",
  purpose: "booking_token" as const,
  gateway: "paysharp" as const,
  gateway_order_id: "sr_1",
  gateway_payment_id: null,
  status: "created" as const,
  checkout: null,
};

beforeEach(() => {
  updates.length = 0;
  updateResult = { data: [{ status: "paid" }], error: null };
  fetchStatus.mockReset();
  logError.mockReset();
});

describe("reconcilePayment", () => {
  it("marks paid only from created or failed, with the gateway's payment id", async () => {
    fetchStatus.mockResolvedValue({ state: "paid", paymentId: "PS1" });
    await expect(reconcilePayment(row)).resolves.toBe("paid");
    expect(updates[0]?.values).toMatchObject({ status: "paid", gateway_payment_id: "PS1" });
    expect(updates[0]?.filters).toContainEqual(["status", ["created", "failed"]]);
    // Other open orders for the same booking are closed once one is paid.
    expect(updates[1]?.values).toMatchObject({ status: "failed" });
    expect(updates[1]?.filters).toEqual(
      expect.arrayContaining([
        ["booking_id", "b1"],
        ["status", "created"],
        ["not.id", "p1"],
      ]),
    );
  });

  it("flags a second paid token for refund instead of failing silently", async () => {
    fetchStatus.mockResolvedValue({ state: "paid", paymentId: "PS2" });
    updateResult = { error: { code: "23505" } };
    await expect(reconcilePayment(row)).resolves.toBe("duplicate_payment_needs_refund");
    expect(logError).toHaveBeenCalledWith(
      "payments.duplicate_payment_needs_refund",
      expect.objectContaining({ paymentId: "PS2" }),
    );
  });

  it("marks failed only from created, and leaves pending orders alone", async () => {
    fetchStatus.mockResolvedValue({
      state: "failed",
      paymentId: null,
      reason: "Payment request expired",
    });
    await expect(reconcilePayment(row)).resolves.toBe("failed");
    expect(updates[0]?.filters).toContainEqual(["status", "created"]);
    fetchStatus.mockResolvedValue({ state: "pending" });
    await expect(reconcilePayment(row)).resolves.toBe("created");
    expect(updates).toHaveLength(1);
  });

  it("never calls a gateway for settled or legacy Razorpay rows", async () => {
    await expect(reconcilePayment({ ...row, status: "paid" })).resolves.toBe("paid");
    await expect(reconcilePayment({ ...row, gateway: "razorpay" })).resolves.toBe("created");
    expect(fetchStatus).not.toHaveBeenCalled();
  });

  it("lets gateway errors through so callers can retry", async () => {
    fetchStatus.mockRejectedValue(new Error("timeout"));
    await expect(reconcilePayment(row)).rejects.toThrow("timeout");
  });
});
