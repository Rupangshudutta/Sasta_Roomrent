import { describe, expect, it } from "vitest";

import {
  adminAdjustSchema,
  freezeSchema,
  reviewWithdrawalSchema,
  walletSettingsSchema,
  walletUseForToken,
  withdrawLimits,
  withdrawSchema,
} from "./schema";

const uuid = "0b0f6c7e-9a52-4c3e-9a0f-6a1e0c1d2e3f";
const base = { cap: 100, tokenAmount: 499, enabled: true, frozen: false };

describe("walletUseForToken", () => {
  it("uses the balance up to the cap", () => {
    expect(walletUseForToken({ ...base, balance: 50 })).toBe(50);
    expect(walletUseForToken({ ...base, balance: 600 })).toBe(100);
  });
  it("always leaves a UPI part, even if the cap is set high", () => {
    expect(walletUseForToken({ ...base, cap: 1000, balance: 1000 })).toBe(498);
  });
  it("uses nothing when off, frozen, empty, negative or with no token", () => {
    expect(walletUseForToken({ ...base, balance: 100, enabled: false })).toBe(0);
    expect(walletUseForToken({ ...base, balance: 100, frozen: true })).toBe(0);
    expect(walletUseForToken({ ...base, balance: 0 })).toBe(0);
    expect(walletUseForToken({ ...base, balance: -50 })).toBe(0);
    expect(walletUseForToken({ ...base, balance: 100, tokenAmount: 0 })).toBe(0);
  });
});

describe("withdrawLimits", () => {
  const settings = { ownerMin: 50, ownerCap: 100, partnerMin: 500 };
  it("owners: between the minimum and the cap", () => {
    expect(withdrawLimits("owner", settings, 300)).toEqual({ min: 50, max: 100 });
    expect(withdrawLimits("owner", settings, 70)).toEqual({ min: 50, max: 70 });
  });
  it("partners: the whole balance from the minimum", () => {
    expect(withdrawLimits("partner", settings, 1250)).toEqual({ min: 500, max: 1250 });
  });
  it("room seekers and admins cannot withdraw", () => {
    expect(withdrawLimits("tenant", settings, 300)).toBeNull();
    expect(withdrawLimits("admin", settings, 300)).toBeNull();
  });
});

describe("wallet forms", () => {
  it("withdrawal amounts are rupees and paise", () => {
    expect(withdrawSchema.safeParse({ amount: "100.50" }).success).toBe(true);
    expect(withdrawSchema.safeParse({ amount: "1.1" }).success).toBe(true);
    expect(withdrawSchema.safeParse({ amount: "100.555" }).success).toBe(false);
    expect(withdrawSchema.safeParse({ amount: "0" }).success).toBe(false);
    expect(withdrawSchema.safeParse({ amount: "abc" }).success).toBe(false);
  });
  it("paid needs a UTR, reject needs a reason", () => {
    expect(
      reviewWithdrawalSchema.safeParse({ withdrawalId: uuid, decision: "paid", reference: "" })
        .success,
    ).toBe(false);
    expect(
      reviewWithdrawalSchema.safeParse({
        withdrawalId: uuid,
        decision: "paid",
        reference: "UTR 4123",
      }).success,
    ).toBe(true);
    expect(
      reviewWithdrawalSchema.safeParse({ withdrawalId: uuid, decision: "reject", note: "no" })
        .success,
    ).toBe(false);
    expect(
      reviewWithdrawalSchema.safeParse({
        withdrawalId: uuid,
        decision: "paid",
        reference: "<script>",
      }).success,
    ).toBe(false);
  });
  it("adjustments need a reason and a positive amount", () => {
    expect(
      adminAdjustSchema.safeParse({
        userId: uuid,
        direction: "credit",
        amount: "25",
        reason: "Goodwill for a delay",
      }).success,
    ).toBe(true);
    expect(
      adminAdjustSchema.safeParse({ userId: uuid, direction: "debit", amount: "-5", reason: "Fix" })
        .success,
    ).toBe(false);
  });
  it("hold needs a reason, release does not", () => {
    expect(freezeSchema.safeParse({ userId: uuid, frozen: "true", reason: "" }).success).toBe(
      false,
    );
    expect(freezeSchema.parse({ userId: uuid, frozen: "false" }).frozen).toBe(false);
  });
  it("settings: checkbox, owner range", () => {
    expect(
      walletSettingsSchema.parse({
        enabled: "on",
        seekerCap: "100",
        ownerCap: "100",
        ownerMin: "50",
        partnerMin: "500",
      }),
    ).toEqual({ enabled: true, seekerCap: 100, ownerCap: 100, ownerMin: 50, partnerMin: 500 });
    expect(
      walletSettingsSchema.parse({
        seekerCap: "0",
        ownerCap: "100",
        ownerMin: "50",
        partnerMin: "0",
      }).enabled,
    ).toBe(false);
    expect(
      walletSettingsSchema.safeParse({
        seekerCap: "100",
        ownerCap: "100",
        ownerMin: "150",
        partnerMin: "500",
      }).success,
    ).toBe(false);
  });
});
