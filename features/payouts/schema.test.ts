import { describe, expect, it } from "vitest";

import { payoutDetailsSchema } from "./schema";

describe("payoutDetailsSchema", () => {
  it("accepts a bank account, dropping spaces and upper-casing the IFSC", () => {
    const result = payoutDetailsSchema.parse({
      method: "bank_account",
      accountHolderName: "Rupa Das",
      accountNumber: "1234 5678 9012",
      confirmAccountNumber: "123456789012",
      ifsc: "hdfc0001234",
    });
    expect(result).toMatchObject({ accountNumber: "123456789012", ifsc: "HDFC0001234" });
  });

  it("rejects mismatched or malformed bank details", () => {
    const base = {
      method: "bank_account",
      accountHolderName: "Rupa Das",
      accountNumber: "123456789012",
      confirmAccountNumber: "123456789012",
      ifsc: "HDFC0001234",
    };
    expect(
      payoutDetailsSchema.safeParse({ ...base, confirmAccountNumber: "123456789013" }).success,
    ).toBe(false);
    expect(
      payoutDetailsSchema.safeParse({
        ...base,
        accountNumber: "12345",
        confirmAccountNumber: "12345",
      }).success,
    ).toBe(false);
    expect(payoutDetailsSchema.safeParse({ ...base, ifsc: "HDFC1001234" }).success).toBe(false);
    expect(payoutDetailsSchema.safeParse({ ...base, accountHolderName: "R" }).success).toBe(false);
  });

  it("accepts UPI IDs case-insensitively and rejects malformed ones", () => {
    expect(
      payoutDetailsSchema.parse({
        method: "upi",
        accountHolderName: "Rupa Das",
        upiId: " Rupa.Das@OkAxis ",
      }),
    ).toMatchObject({ upiId: "rupa.das@okaxis" });
    expect(
      payoutDetailsSchema.safeParse({ method: "upi", accountHolderName: "Rupa Das", upiId: "rupa" })
        .success,
    ).toBe(false);
    expect(
      payoutDetailsSchema.safeParse({
        method: "upi",
        accountHolderName: "Rupa Das",
        upiId: "rupa@1bank",
      }).success,
    ).toBe(false);
  });

  it("has no card option", () => {
    expect(
      payoutDetailsSchema.safeParse({
        method: "card",
        accountHolderName: "Rupa Das",
        cardNumber: "4111111111111111",
      }).success,
    ).toBe(false);
  });
});
