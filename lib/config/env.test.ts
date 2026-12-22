import { describe, expect, it } from "vitest";

import { EnvValidationError, missingForCapability, parsePublicEnv, parseServerEnv } from "./env";

const validPublic = {
  NEXT_PUBLIC_SITE_URL: "https://sasta-roomrent.rupangshudutta.workers.dev",
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

describe("parsePublicEnv", () => {
  it("accepts a minimal valid configuration", () => {
    const env = parsePublicEnv(validPublic);
    expect(env.NEXT_PUBLIC_SITE_URL).toBe("https://sasta-roomrent.rupangshudutta.workers.dev");
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe(validPublic.NEXT_PUBLIC_SUPABASE_URL);
  });

  it("rejects a missing Supabase URL with a readable message", () => {
    const partial = { ...validPublic, NEXT_PUBLIC_SUPABASE_URL: undefined };
    expect(() => parsePublicEnv(partial)).toThrow(EnvValidationError);
    expect(() => parsePublicEnv(partial)).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("requires the site URL explicitly (no localhost default leaks into bundles)", () => {
    expect(() => parsePublicEnv({ ...validPublic, NEXT_PUBLIC_SITE_URL: undefined })).toThrow(
      /NEXT_PUBLIC_SITE_URL/,
    );
  });

  it("rejects a publishable key accidentally placed in the URL slot", () => {
    expect(() =>
      parsePublicEnv({ ...validPublic, NEXT_PUBLIC_SUPABASE_URL: "sb_publishable_oops" }),
    ).toThrow(EnvValidationError);
  });
});

describe("parseServerEnv", () => {
  it("defaults boolean flags to false and parses the string 'true'", () => {
    expect(parseServerEnv({}).SUPABASE_TIMING_LOG).toBe(false);
    expect(parseServerEnv({ SUPABASE_TIMING_LOG: "true" }).SUPABASE_TIMING_LOG).toBe(true);
  });

  it("rejects non-boolean flag values instead of silently treating them as false", () => {
    expect(() => parseServerEnv({ SUPABASE_TIMING_LOG: "yes" })).toThrow(EnvValidationError);
  });

  it("ignores the retired PAYMENTS_ENABLED variable (payments are switched in Admin, issue #61)", () => {
    expect(parseServerEnv({ PAYMENTS_ENABLED: "true" })).not.toHaveProperty("PAYMENTS_ENABLED");
  });
});

describe("payment gateway settings", () => {
  it("defaults Cashfree to sandbox and Zoho to the India data centre", () => {
    const env = parseServerEnv({});
    expect(env.CASHFREE_ENVIRONMENT).toBe("sandbox");
    expect(env.ZOHO_PAYMENTS_API_BASE_URL).toBe("https://payments.zoho.in/api/v1");
    expect(env.ZOHO_PAYMENTS_TEST_MODE).toBe(false);
  });

  it("rejects a short Paysharp webhook token and a payout key that is not 32 bytes", () => {
    expect(() => parseServerEnv({ PAYSHARP_WEBHOOK_TOKEN: "short" })).toThrow(EnvValidationError);
    expect(() => parseServerEnv({ PAYOUT_DATA_KEY: Buffer.alloc(16).toString("base64") })).toThrow(
      /PAYOUT_DATA_KEY/,
    );
    expect(
      parseServerEnv({ PAYOUT_DATA_KEY: Buffer.alloc(32, 1).toString("base64") }).PAYOUT_DATA_KEY,
    ).toBeDefined();
  });

  it("rejects a non-numeric Zoho account id", () => {
    expect(() => parseServerEnv({ ZOHO_PAYMENTS_ACCOUNT_ID: "abc" })).toThrow(EnvValidationError);
  });
});

describe("missingForCapability", () => {
  it("lists exactly the unset names for a capability", () => {
    expect(missingForCapability("cashfree", { CASHFREE_CLIENT_ID: "a" })).toEqual([
      "CASHFREE_CLIENT_SECRET",
    ]);
  });

  it("returns an empty list when everything is present", () => {
    expect(missingForCapability("email", { RESEND_API_KEY: "a", EMAIL_FROM: "b" })).toEqual([]);
  });
});
