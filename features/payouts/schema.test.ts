import { describe, expect, it } from "vitest";

import {
  defaultCommissionSchema,
  markTokenSentSchema,
  ownerCommissionSchema,
  payoutDetailsSchema,
} from "./schema";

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

describe("markTokenSentSchema", () => {
  const paymentId = "6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";

  it("trims the reference and drops an empty note", () => {
    const parsed = markTokenSentSchema.parse({ paymentId, reference: "  UTR1234567 ", note: "" });
    expect(parsed).toEqual({ paymentId, reference: "UTR1234567", note: undefined });
  });

  it("refuses a missing or too short reference", () => {
    expect(markTokenSentSchema.safeParse({ paymentId, reference: "ab" }).success).toBe(false);
    expect(markTokenSentSchema.safeParse({ paymentId }).success).toBe(false);
  });

  it("refuses a payment id that is not a uuid", () => {
    expect(markTokenSentSchema.safeParse({ paymentId: "1", reference: "UTR1234567" }).success).toBe(
      false,
    );
  });
});

describe("commission schemas", () => {
  const ownerId = "6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";

  it("an empty rate means 'back to the default'", () => {
    expect(ownerCommissionSchema.parse({ ownerId, rate: "  " }).rate).toBeNull();
    expect(ownerCommissionSchema.parse({ ownerId }).rate).toBeNull();
  });

  it("parses 5 and 7.5, refuses 100, negatives, three decimals and words", () => {
    expect(ownerCommissionSchema.parse({ ownerId, rate: "5" }).rate).toBe(5);
    expect(defaultCommissionSchema.parse({ rate: "7.5" }).rate).toBe(7.5);
    for (const rate of ["100", "-1", "2.125", "ten"])
      expect(defaultCommissionSchema.safeParse({ rate }).success).toBe(false);
  });
});
