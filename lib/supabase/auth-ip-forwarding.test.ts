import { describe, expect, it, vi } from "vitest";

import { FORWARDED_FOR_HEADER, trustedClientIp, withAuthIpForwarding } from "./auth-ip-forwarding";

const supabaseUrl = "https://abc.supabase.co";
const publishableKey = "sb_publishable_pub";
const secretKey = "sb_secret_sec";

function recorder() {
  const calls: { url: string; headers: Headers }[] = [];
  const baseFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, headers: new Headers(init?.headers) });
    return new Response("{}");
  }) as unknown as typeof fetch;
  return { calls, baseFetch };
}

const clientHeaders = (bearer: string) => ({ apikey: publishableKey, Authorization: bearer });

describe("trustedClientIp", () => {
  it("reads only cf-connecting-ip, never the client-controlled X-Forwarded-For", () => {
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "49.36.10.7" }))).toBe("49.36.10.7");
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": " 2409:40e3::1 " }))).toBe(
      "2409:40e3::1",
    );
    expect(trustedClientIp(new Headers({ "x-forwarded-for": "1.2.3.4" }))).toBeNull();
  });

  it("rejects values that are not an IP address", () => {
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "unknown" }))).toBeNull();
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "1.2.3.4, 5.6.7.8" }))).toBeNull();
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "" }))).toBeNull();
  });
});

describe("withAuthIpForwarding", () => {
  it("leaves the client as it is without a new-format secret key or a visitor IP", () => {
    const { baseFetch } = recorder();
    const base = { supabaseUrl, publishableKey, baseFetch };
    expect(withAuthIpForwarding({ ...base, secretKey: undefined, clientIp: "1.2.3.4" })).toBe(
      baseFetch,
    );
    expect(
      withAuthIpForwarding({ ...base, secretKey: "eyJhbGciOi.legacy", clientIp: "1.2.3.4" }),
    ).toBe(baseFetch);
    expect(withAuthIpForwarding({ ...base, secretKey, clientIp: null })).toBe(baseFetch);
    expect(
      withAuthIpForwarding({ supabaseUrl, publishableKey, secretKey: undefined, clientIp: null }),
    ).toBeUndefined();
  });

  it("sends the secret key and the visitor IP on Auth calls made without a session", async () => {
    const { calls, baseFetch } = recorder();
    const send = withAuthIpForwarding({
      supabaseUrl,
      publishableKey,
      secretKey,
      clientIp: "49.36.10.7",
      baseFetch,
    })!;
    await send(`${supabaseUrl}/auth/v1/signup`, {
      method: "POST",
      headers: clientHeaders(`Bearer ${publishableKey}`),
    });
    expect(calls[0]!.headers.get("apikey")).toBe(secretKey);
    expect(calls[0]!.headers.get("authorization")).toBe(`Bearer ${secretKey}`);
    expect(calls[0]!.headers.get(FORWARDED_FOR_HEADER)).toBe("49.36.10.7");
  });

  it("keeps a signed-in user's access token, so /user still acts as that user", async () => {
    const { calls, baseFetch } = recorder();
    const send = withAuthIpForwarding({
      supabaseUrl,
      publishableKey,
      secretKey,
      clientIp: "49.36.10.7",
      baseFetch,
    })!;
    await send(new URL(`${supabaseUrl}/auth/v1/user`), {
      method: "PUT",
      headers: clientHeaders("Bearer user.jwt.token"),
    });
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer user.jwt.token");
    expect(calls[0]!.headers.get("apikey")).toBe(secretKey);
    expect(calls[0]!.headers.get(FORWARDED_FOR_HEADER)).toBe("49.36.10.7");
  });

  it("never touches database or storage calls, so Row Level Security still applies", async () => {
    const { calls, baseFetch } = recorder();
    const send = withAuthIpForwarding({
      supabaseUrl,
      publishableKey,
      secretKey,
      clientIp: "49.36.10.7",
      baseFetch,
    })!;
    for (const path of [
      "/rest/v1/properties?select=*",
      "/storage/v1/object/x",
      "/rest/v1/auth/v1/",
    ])
      await send(`${supabaseUrl}${path}`, { headers: clientHeaders(`Bearer ${publishableKey}`) });
    for (const call of calls) {
      expect(call.headers.get("apikey")).toBe(publishableKey);
      expect(call.headers.get("authorization")).toBe(`Bearer ${publishableKey}`);
      expect(call.headers.has(FORWARDED_FOR_HEADER)).toBe(false);
    }
  });

  it("never sends the secret key to another host", async () => {
    const { calls, baseFetch } = recorder();
    const send = withAuthIpForwarding({
      supabaseUrl,
      publishableKey,
      secretKey,
      clientIp: "49.36.10.7",
      baseFetch,
    })!;
    for (const url of [
      "https://evil.example/auth/v1/token",
      "https://abc.supabase.co.evil.example/auth/v1/token",
    ])
      await send(url, { headers: clientHeaders(`Bearer ${publishableKey}`) });
    for (const call of calls) {
      expect(call.headers.get("apikey")).toBe(publishableKey);
      expect(call.headers.has(FORWARDED_FOR_HEADER)).toBe(false);
    }
  });

  it("reads headers from a Request when no init is given", async () => {
    const { calls, baseFetch } = recorder();
    const send = withAuthIpForwarding({
      supabaseUrl,
      publishableKey,
      secretKey,
      clientIp: "2409:40e3::1",
      baseFetch,
    })!;
    await send(
      new Request(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: clientHeaders(`Bearer ${publishableKey}`),
      }),
    );
    expect(calls[0]!.headers.get("apikey")).toBe(secretKey);
    expect(calls[0]!.headers.get(FORWARDED_FOR_HEADER)).toBe("2409:40e3::1");
  });
});
