import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PendingSignupCandidate } from "./pending-signup.rules";

vi.mock("server-only", () => ({}));

type Row = { id: string };
const state = {
  configured: true,
  byEmail: [] as Row[],
  byPhone: [] as Row[],
  lookupError: null as { code: string } | null,
  users: new Map<string, PendingSignupCandidate>(),
  deleteError: null as { code: string; status: number } | null,
  deleted: [] as string[],
};

vi.mock("@/lib/supabase/admin", () => ({
  isAdminClientConfigured: () => state.configured,
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: (column: string) => ({
          limit: async () => ({
            data: state.lookupError ? null : column === "email" ? state.byEmail : state.byPhone,
            error: state.lookupError,
          }),
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const user = state.users.get(id);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: {} };
        },
        deleteUser: async (id: string) => {
          if (!state.deleteError) state.deleted.push(id);
          return { error: state.deleteError };
        },
      },
    },
  }),
}));

const { releaseExpiredPendingSignups } = await import("./pending-signup");

const longAgo = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString();
const expiredPending: PendingSignupCandidate = {
  created_at: longAgo,
  confirmation_sent_at: longAgo,
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  state.configured = true;
  state.byEmail = [];
  state.byPhone = [];
  state.lookupError = null;
  state.users = new Map();
  state.deleteError = null;
  state.deleted = [];
});
afterEach(() => vi.restoreAllMocks());

describe("releaseExpiredPendingSignups", () => {
  it("removes an expired unconfirmed sign-up holding the email or the number", async () => {
    state.byEmail = [{ id: "a" }];
    state.byPhone = [{ id: "b" }];
    state.users.set("a", expiredPending);
    state.users.set("b", expiredPending);
    await releaseExpiredPendingSignups("asha@example.com", "9876543210");
    expect(state.deleted.sort()).toEqual(["a", "b"]);
  });

  it("checks an account matched by both email and number once", async () => {
    state.byEmail = [{ id: "a" }];
    state.byPhone = [{ id: "a" }];
    state.users.set("a", expiredPending);
    await releaseExpiredPendingSignups("asha@example.com", "9876543210");
    expect(state.deleted).toEqual(["a"]);
  });

  it("never removes a confirmed account", async () => {
    state.byPhone = [{ id: "c" }];
    state.users.set("c", { ...expiredPending, email_confirmed_at: longAgo });
    await releaseExpiredPendingSignups("someone@example.com", "9876543210");
    expect(state.deleted).toEqual([]);
  });

  it("does nothing without the secret key", async () => {
    state.configured = false;
    state.byPhone = [{ id: "a" }];
    state.users.set("a", expiredPending);
    await releaseExpiredPendingSignups("asha@example.com", "9876543210");
    expect(state.deleted).toEqual([]);
  });

  it("carries on quietly when a lookup or delete fails", async () => {
    state.lookupError = { code: "PGRST000" };
    await expect(
      releaseExpiredPendingSignups("asha@example.com", "9876543210"),
    ).resolves.toBeUndefined();

    state.lookupError = null;
    state.byPhone = [{ id: "a" }];
    state.users.set("a", expiredPending);
    state.deleteError = { code: "unexpected_failure", status: 500 };
    await expect(
      releaseExpiredPendingSignups("asha@example.com", "9876543210"),
    ).resolves.toBeUndefined();
    expect(state.deleted).toEqual([]);
  });
});
