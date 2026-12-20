import { describe, expect, it } from "vitest";

import { normalizeReferralCode, referralCodeSchema, registerSchema } from "@/features/auth/schema";

import {
  leadSchema,
  partnerDecisionSchema,
  recordPayoutSchema,
  referralLink,
  referralSettingsSchema,
  rewardDecisionSchema,
} from "./schema";

const uuid = "8f14e45f-ceea-4c6b-9e8c-1b2a3c4d5e6f";

describe("referral codes", () => {
  it.each([
    ["sr-7k2qda", "SR-7K2QDA"],
    [" SR 7K2 QDA ", "SR-7K2QDA"],
    ["7k2qda", "SR-7K2QDA"],
    ["SR7K2QDA", "SR-7K2QDA"],
  ])("normalises %s", (input, expected) => {
    expect(normalizeReferralCode(input)).toBe(expected);
    expect(referralCodeSchema.parse(input)).toBe(expected);
  });
  it("keeps an empty code empty", () => {
    expect(referralCodeSchema.parse("  ")).toBe("");
  });
  it.each(["SR-0O1I23", "SR-ABC", "hello world", "SR-7K2QDAX"])("rejects %s", (input) => {
    expect(referralCodeSchema.safeParse(input).success).toBe(false);
  });
  it("is optional at sign-up, and partner is a sign-up role", () => {
    const base = {
      role: "partner",
      firstName: "Paresh",
      lastName: "Shah",
      email: "p@example.com",
      phone: "9876543210",
      password: "Str0ng!pass",
      confirmPassword: "Str0ng!pass",
      agreeTerms: "on",
    };
    expect(registerSchema.safeParse(base).success).toBe(true);
    const withCode = registerSchema.parse({
      ...base,
      referralCode: "sr-7k2qda",
      workArea: "Madhapur",
    });
    expect(withCode.referralCode).toBe("SR-7K2QDA");
    expect(registerSchema.safeParse({ ...base, role: "admin" }).success).toBe(false);
  });
  it("builds the share link with the code and the owner tab", () => {
    expect(referralLink("https://sastaroom.example", "SR-7K2QDA")).toBe(
      "https://sastaroom.example/register?role=owner&ref=SR-7K2QDA",
    );
  });
});

describe("leadSchema", () => {
  it("normalises the phone and accepts Indian names", () => {
    const lead = leadSchema.parse({ ownerName: "Rāmesh Kumar", ownerPhone: "+91 98765 43210" });
    expect(lead.ownerPhone).toBe("9876543210");
  });
  it("rejects a bad phone and a missing name", () => {
    expect(leadSchema.safeParse({ ownerName: "R", ownerPhone: "12345" }).success).toBe(false);
  });
});

describe("admin decisions", () => {
  it("needs a reason to reject a reward or a partner", () => {
    expect(rewardDecisionSchema.safeParse({ rewardId: uuid, decision: "reject" }).success).toBe(
      false,
    );
    expect(
      rewardDecisionSchema.safeParse({ rewardId: uuid, decision: "reject", note: "Fake owner" })
        .success,
    ).toBe(true);
    expect(rewardDecisionSchema.safeParse({ rewardId: uuid, decision: "approve" }).success).toBe(
      true,
    );
    expect(partnerDecisionSchema.safeParse({ userId: uuid, status: "suspended" }).success).toBe(
      false,
    );
    expect(partnerDecisionSchema.safeParse({ userId: uuid, status: "approved" }).success).toBe(
      true,
    );
  });
  it("accepts a UTR and refuses odd characters", () => {
    expect(
      recordPayoutSchema.safeParse({ recipientId: uuid, reference: "UTR 412345678901" }).success,
    ).toBe(true);
    expect(recordPayoutSchema.safeParse({ recipientId: uuid, reference: "<script>" }).success).toBe(
      false,
    );
  });
  it("rounds settings to paise and refuses negatives", () => {
    expect(referralSettingsSchema.parse({ rewardAmount: "50.005", minPayout: "500" })).toEqual({
      rewardAmount: 50.01,
      minPayout: 500,
    });
    expect(referralSettingsSchema.safeParse({ rewardAmount: "-1", minPayout: "500" }).success).toBe(
      false,
    );
  });
});
