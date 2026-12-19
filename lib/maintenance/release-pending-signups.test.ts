import { afterEach, describe, expect, it, vi } from "vitest";

import { releasePendingSignups } from "./release-pending-signups";

const supabaseUrl = "https://example.supabase.co";
const secretKey = "test-secret";

function logLines(spy: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return spy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

describe("releasePendingSignups", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("calls the service-role RPC with no arguments and logs how many accounts went", async () => {
    const fetchMock = vi.fn(async () => new Response("3", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await releasePendingSignups({ supabaseUrl, secretKey });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${supabaseUrl}/rest/v1/rpc/release_expired_pending_signups`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    expect(init.headers).toMatchObject({ apikey: secretKey, Authorization: `Bearer ${secretKey}` });
    expect(logLines(warn)).toContainEqual(
      expect.objectContaining({ level: "info", event: "auth.pending_released", accounts: 3 }),
    );
  });

  it("skips without calling Supabase when the secret key is missing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await releasePendingSignups({ supabaseUrl, secretKey: undefined });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(logLines(warn)).toContainEqual(
      expect.objectContaining({ level: "warn", event: "auth.pending_release skipped" }),
    );
  });

  it("logs an HTTP error (e.g. migration 0030 not applied yet) without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not found", { status: 404 })),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(releasePendingSignups({ supabaseUrl, secretKey })).resolves.toBeUndefined();

    expect(logLines(error)).toContainEqual(
      expect.objectContaining({ event: "auth.pending_release failed", status: 404 }),
    );
  });

  it("logs a network failure by error name only, never the key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError(`fetch failed for ${secretKey}`);
      }),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(releasePendingSignups({ supabaseUrl, secretKey })).resolves.toBeUndefined();

    const lines = logLines(error);
    expect(lines).toContainEqual(
      expect.objectContaining({ event: "auth.pending_release failed", error: "TypeError" }),
    );
    expect(JSON.stringify(lines)).not.toContain(secretKey);
  });
});
