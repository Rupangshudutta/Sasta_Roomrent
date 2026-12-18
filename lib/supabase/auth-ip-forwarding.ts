import { z } from "zod";

/**
 * Makes Supabase Auth rate limit each visitor by their own IP instead of our Worker's.
 *
 * Why: Supabase Auth limits sign-up, password reset, email-link verification, sign-in and
 * session refresh per IP address. We call Auth only from the server (Server Actions, route
 * handlers, proxy.ts), so Supabase sees the Worker, and Cloudflare gives every Worker
 * subrequest to another Cloudflare zone the same address. Without this the whole site shares
 * one bucket (issue #33).
 *
 * How: Supabase's "IP address forwarding" reads the visitor's IP from `Sb-Forwarded-For`, but
 * only on requests made with a secret key (`sb_secret_…`; legacy service_role keys are not
 * supported). This wraps the client's fetch so that only requests to our own project's
 * `/auth/v1/` endpoints switch to the secret key and carry the header. Database and Storage
 * requests are left untouched, so they keep the publishable key and Row Level Security still
 * applies to them. The signed-in user's own access token is never replaced.
 *
 * The forwarding switch is in the Supabase dashboard (Authentication > Rate Limits > Enable IP
 * address forwarding). Until it is on, Supabase ignores the header and nothing changes.
 *
 * https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding
 */
export const FORWARDED_FOR_HEADER = "sb-forwarded-for";

const ipAddress = z.union([z.ipv4(), z.ipv6()]);

/**
 * The visitor's IP, or null when there is no trustworthy one.
 *
 * Only `cf-connecting-ip` is used: Cloudflare sets it at the edge and a client cannot change
 * it. The leftmost `X-Forwarded-For` entry is whatever the client sent, so trusting it would let
 * anyone pick the IP that Supabase counts them under.
 */
export function trustedClientIp(headers: Pick<Headers, "get">): string | null {
  const ip = headers.get("cf-connecting-ip")?.trim();
  return ip && ipAddress.safeParse(ip).success ? ip : null;
}

export type AuthIpForwardingOptions = {
  supabaseUrl: string;
  publishableKey: string;
  secretKey: string | undefined;
  clientIp: string | null;
  /** The fetch the client would otherwise use (e.g. timedFetch); undefined means global fetch. */
  baseFetch?: typeof fetch;
};

/**
 * Returns a fetch for a Supabase client, or `baseFetch` unchanged when forwarding cannot apply:
 * no new-format secret key, or no trusted visitor IP (then Auth limits by the Worker, as before).
 */
export function withAuthIpForwarding({
  supabaseUrl,
  publishableKey,
  secretKey,
  clientIp,
  baseFetch,
}: AuthIpForwardingOptions): typeof fetch | undefined {
  if (!secretKey?.startsWith("sb_secret_") || !clientIp) return baseFetch;
  const send = baseFetch ?? ((input, init) => fetch(input, init));
  const authPrefix = `${new URL(supabaseUrl).origin}/auth/v1/`;

  return (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    // Never send the secret key anywhere but our own project's Auth API.
    if (!url.startsWith(authPrefix)) return send(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {}));
    headers.set("apikey", secretKey);
    // auth-js sends the client's key as the bearer when there is no session. A user's access
    // token (e.g. on /user) stays as it is, so the request still acts as that user.
    if (headers.get("authorization") === `Bearer ${publishableKey}`) {
      headers.set("authorization", `Bearer ${secretKey}`);
    }
    headers.set(FORWARDED_FOR_HEADER, clientIp);
    return send(input, { ...init, headers });
  };
}
