/**
 * Security headers sent on every response. Single source of truth for both delivery paths
 * on Cloudflare Workers:
 *
 * - Worker-rendered responses (pages, Route Handlers, Server Actions) get them from
 *   `next.config.ts` `headers()`, which OpenNext applies in its routing layer.
 * - Static files served straight from the Workers assets binding (`/_next/static/*`,
 *   `public/*`) never reach the worker, so `public/_headers` repeats them.
 *   `security-headers.test.ts` fails if that file drifts from this list.
 *
 * Values are identical to the former `netlify.toml` [[headers]] block.
 *
 * CSP: scripts only from us and the backup gateways' checkouts (Cashfree JS SDK, Zoho Payments
 * widget); 'unsafe-inline' is required by Next.js hydration scripts until nonces are wired
 * through proxy.ts. Images cover Supabase Storage, the Unsplash city imagery and the
 * checkouts' logos. Frames: the Cashfree and Zoho checkout windows only. Paysharp needs no
 * entry: its QR code is a data: image and its UPI links open the customer's UPI app.
 */
export const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Content-Security-Policy",
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://sdk.cashfree.com https://static.zohocdn.com; style-src 'self' 'unsafe-inline' https://static.zohocdn.com; img-src 'self' data: blob: https://*.supabase.co https://images.unsplash.com https://*.cashfree.com https://*.zohocdn.com; font-src 'self' data: https://static.zohocdn.com; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.cashfree.com https://*.zoho.in https://*.zohocdn.com; frame-src https://*.cashfree.com https://*.zoho.in https://*.zohocdn.com; object-src 'none'; base-uri 'self'; form-action 'self' https://*.cashfree.com https://*.zoho.in; frame-ancestors 'none'; upgrade-insecure-requests",
  },
] as const satisfies ReadonlyArray<{ key: string; value: string }>;
