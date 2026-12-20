import { describe, expect, it } from "vitest";

import { rateLimitRules } from "./rate-limit.rules";

describe("rate limit rules", () => {
  it("every rule has a positive limit and window and a unique scope", () => {
    const scopes = new Set<string>();
    for (const rule of Object.values(rateLimitRules)) {
      expect(rule.limit).toBeGreaterThan(0);
      expect(rule.windowSeconds).toBeGreaterThan(0);
      expect(scopes.has(rule.scope)).toBe(false);
      scopes.add(rule.scope);
    }
  });

  it("never outlives the daily purge, which would reset a counter mid-window", () => {
    // purge_rate_limits() (migration 0016, run daily by worker.ts) deletes rows untouched for a day.
    // A longer window would lose its count early; raise the purge interval first.
    const purgeAfterSeconds = 24 * 60 * 60;
    for (const rule of Object.values(rateLimitRules)) {
      expect(rule.windowSeconds).toBeLessThanOrEqual(purgeAfterSeconds);
    }
  });

  it("keeps credential endpoints tighter than content endpoints", () => {
    expect(rateLimitRules.forgotPassword.limit).toBeLessThanOrEqual(rateLimitRules.login.limit);
    expect(rateLimitRules.login.limit).toBeLessThan(rateLimitRules.loginIp.limit);
    expect(rateLimitRules.forgotPassword.limit).toBeLessThan(rateLimitRules.forgotPasswordIp.limit);
    expect(rateLimitRules.register.limit).toBeLessThan(rateLimitRules.loginIp.limit);
    // Password re-checks are per signed-in account, so they stay below the per-email login cap.
    expect(rateLimitRules.changePassword.limit).toBeLessThanOrEqual(rateLimitRules.login.limit);
    expect(rateLimitRules.deleteAccount.limit).toBeLessThanOrEqual(rateLimitRules.login.limit);
  });
});
