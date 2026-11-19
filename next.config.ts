import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";

import { securityHeaders } from "./lib/config/security-headers";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Typed routes: <Link href> and redirect() targets are checked against real routes.
  typedRoutes: true,
  async headers() {
    // Static assets get the same list from public/_headers (see lib/config/security-headers.ts).
    return [{ source: "/:path*", headers: [...securityHeaders] }];
  },
  images: {
    // On Cloudflare Workers, /_next/image is served by OpenNext through the IMAGES binding
    // (Cloudflare Images) declared in wrangler.jsonc. remotePatterns are still enforced.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      // City and hero imagery used by the marketing pages (from the prototype).
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
};

export default nextConfig;

// Makes Cloudflare bindings (getCloudflareContext) available under `next dev`. No-op in builds.
initOpenNextCloudflareForDev();
