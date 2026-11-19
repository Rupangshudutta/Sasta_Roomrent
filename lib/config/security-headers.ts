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
 * CSP: scripts only from us and Razorpay Checkout; 'unsafe-inline' is required by Next.js
 * hydration scripts until nonces are wired through proxy.ts. Images cover Supabase Storage
 * and the Unsplash city imagery. Frames: Razorpay's modal only.
 */
export const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Content-Security-Policy",
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.supabase.co https://images.unsplash.com https://*.razorpay.com; font-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.razorpay.com https://lumberjack.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; object-src 'none'; base-uri 'self'; form-action 'self' https://api.razorpay.com; frame-ancestors 'none'; upgrade-insecure-requests",
  },
] as const satisfies ReadonlyArray<{ key: string; value: string }>;
