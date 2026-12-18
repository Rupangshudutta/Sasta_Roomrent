import { describe, expect, it } from "vitest";

import {
  isReleasablePendingSignup,
  pendingSignupHoldSeconds,
  type PendingSignupCandidate,
} from "./pending-signup.rules";

const now = Date.parse("2026-12-18T12:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 60 * 60 * 1000).toISOString();

/** A sign-up whose confirmation email went out two hours ago and was never used. */
function pending(overrides: Partial<PendingSignupCandidate> = {}): PendingSignupCandidate {
  return {
    created_at: hoursAgo(2),
    confirmation_sent_at: hoursAgo(2),
    email_confirmed_at: undefined,
    phone_confirmed_at: undefined,
    confirmed_at: undefined,
    last_sign_in_at: undefined,
    invited_at: undefined,
    banned_until: undefined,
    deleted_at: undefined,
    ...overrides,
  };
}

describe("isReleasablePendingSignup", () => {
  it("releases an unconfirmed sign-up once its link has expired", () => {
    expect(isReleasablePendingSignup(pending(), now)).toBe(true);
  });

  it("keeps a sign-up whose link may still be used", () => {
    expect(isReleasablePendingSignup(pending({ confirmation_sent_at: hoursAgo(0.5) }), now)).toBe(
      false,
    );
  });

  it("counts from the latest resend, not from sign-up", () => {
    const resent = pending({ created_at: hoursAgo(30), confirmation_sent_at: hoursAgo(0.2) });
    expect(isReleasablePendingSignup(resent, now)).toBe(false);
  });

  it("falls back to created_at when no email was recorded", () => {
    expect(isReleasablePendingSignup(pending({ confirmation_sent_at: undefined }), now)).toBe(true);
  });

  it("never releases a confirmed or used account", () => {
    for (const overrides of [
      { email_confirmed_at: hoursAgo(1) },
      { confirmed_at: hoursAgo(1) },
      { phone_confirmed_at: hoursAgo(1) },
      { last_sign_in_at: hoursAgo(1) },
    ]) {
      expect(isReleasablePendingSignup(pending(overrides), now)).toBe(false);
    }
  });

  it("leaves invited, banned and soft-deleted accounts to admins", () => {
    for (const overrides of [
      { invited_at: hoursAgo(5) },
      { banned_until: "2099-01-01T00:00:00Z" },
      { deleted_at: hoursAgo(5) },
    ]) {
      expect(isReleasablePendingSignup(pending(overrides), now)).toBe(false);
    }
  });

  it("keeps the account when its dates cannot be read", () => {
    expect(
      isReleasablePendingSignup(
        pending({ confirmation_sent_at: "not a date", created_at: "also not" }),
        now,
      ),
    ).toBe(false);
  });

  it("holds for exactly the configured time", () => {
    const edge = new Date(now - pendingSignupHoldSeconds * 1000).toISOString();
    expect(isReleasablePendingSignup(pending({ confirmation_sent_at: edge }), now)).toBe(false);
    expect(isReleasablePendingSignup(pending({ confirmation_sent_at: edge }), now + 1)).toBe(true);
  });
});
