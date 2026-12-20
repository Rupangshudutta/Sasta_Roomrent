import { afterEach, describe, expect, it, vi } from "vitest";

import { releaseWalletHolds } from "./release-wallet-holds";

const supabaseUrl = "https://example.supabase.co";
const secretKey = "test-secret";

function logLines(spy: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return spy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

describe("releaseWalletHolds", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("calls the service-role RPC and logs how many holds went back", async () => {
    const fetchMock = vi.fn(async () => new Response("2", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await releaseWalletHolds({ supabaseUrl, secretKey });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${supabaseUrl}/rest/v1/rpc/release_stale_wallet_holds`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ apikey: secretKey, Authorization: `Bearer ${secretKey}` });
    expect(logLines(warn)).toContainEqual(
      expect.objectContaining({ level: "info", event: "wallet.holds_released", payments: 2 }),
    );
  });

  it("skips without calling Supabase when the secret key is missing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await releaseWalletHolds({ supabaseUrl, secretKey: undefined });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("logs a failure without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(releaseWalletHolds({ supabaseUrl, secretKey })).resolves.toBeUndefined();

    expect(logLines(error)).toContainEqual(
      expect.objectContaining({ event: "wallet.hold_release failed", error: "TypeError" }),
    );
  });
});
