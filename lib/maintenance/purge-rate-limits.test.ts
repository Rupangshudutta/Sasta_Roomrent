import { afterEach, describe, expect, it, vi } from "vitest";

import { purgeRateLimits } from "./purge-rate-limits";

const supabaseUrl = "https://example.supabase.co";
const secretKey = "test-secret";

function logLines(spy: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return spy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

describe("purgeRateLimits", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("calls the service-role RPC with the secret key and logs the rows removed", async () => {
    const fetchMock = vi.fn(async () => new Response("42", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await purgeRateLimits({ supabaseUrl, secretKey });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${supabaseUrl}/rest/v1/rpc/purge_rate_limits`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ apikey: secretKey, Authorization: `Bearer ${secretKey}` });
    expect(logLines(warn)).toContainEqual(
      expect.objectContaining({ level: "info", event: "rate_limit.purged", rows: 42 }),
    );
  });

  it("skips without calling Supabase when the secret key is missing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await purgeRateLimits({ supabaseUrl, secretKey: undefined });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(logLines(warn)).toContainEqual(
      expect.objectContaining({ level: "warn", event: "rate_limit.purge skipped" }),
    );
  });

  it("logs an HTTP error without throwing, so the cron run carries on", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("denied", { status: 401 })),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(purgeRateLimits({ supabaseUrl, secretKey })).resolves.toBeUndefined();

    expect(logLines(error)).toContainEqual(
      expect.objectContaining({ event: "rate_limit.purge failed", status: 401 }),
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

    await expect(purgeRateLimits({ supabaseUrl, secretKey })).resolves.toBeUndefined();

    const lines = logLines(error);
    expect(lines).toContainEqual(
      expect.objectContaining({ event: "rate_limit.purge failed", error: "TypeError" }),
    );
    expect(JSON.stringify(lines)).not.toContain(secretKey);
  });
});
