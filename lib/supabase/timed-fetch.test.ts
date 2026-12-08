import { afterEach, describe, expect, it, vi } from "vitest";

import { describeSupabaseTarget, timedFetch } from "./timed-fetch";

const base = "https://example.supabase.co";

describe("describeSupabaseTarget", () => {
  it("names tables, RPCs and services without the query string", () => {
    expect(describeSupabaseTarget(`${base}/rest/v1/properties?select=*&title=ilike.*secret*`)).toBe(
      "rest:properties",
    );
    expect(describeSupabaseTarget(`${base}/rest/v1/rpc/search_listing_cards`)).toBe(
      "rpc:search_listing_cards",
    );
    expect(describeSupabaseTarget(new URL(`${base}/auth/v1/token?grant_type=refresh_token`))).toBe(
      "auth:token",
    );
    expect(describeSupabaseTarget(new Request(`${base}/storage/v1/object/list/x`))).toBe(
      "storage:object",
    );
    expect(describeSupabaseTarget(`${base}/functions/v1/x`)).toBe("other");
    expect(describeSupabaseTarget("not a url")).toBe("unknown");
  });
});

describe("timedFetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is off unless enabled, so the clients keep their default fetch", () => {
    expect(timedFetch(false)).toBeUndefined();
  });

  it("logs one line per call with target, status and duration", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("[]", { status: 200 })),
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const instrumented = timedFetch(true);
    const response = await instrumented?.(`${base}/rest/v1/cities?select=*`);

    expect(response?.status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(warn.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(line).toMatchObject({ event: "db.call", target: "rest:cities", status: 200 });
    expect(typeof line.ms).toBe("number");
    expect(String(warn.mock.calls[0]?.[0])).not.toContain("select=");
  });
});
