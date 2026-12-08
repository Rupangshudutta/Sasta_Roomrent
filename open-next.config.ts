import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * OpenNext Cloudflare adapter config.
 *
 * No incremental cache override: every page is dynamic (it reads the Supabase session cookie),
 * so OpenNext's default "dummy" store is enough for pages. That store also makes
 * `unstable_cache` a no-op, which is why cross-request data caching (reference data, stats,
 * featured listings) uses lib/cache/shared-cache.ts, an in-memory cache per Worker isolate,
 * instead. R2 is not enabled on the account and the Cache API does nothing on *.workers.dev;
 * once both are available, the R2 incremental cache wrapped in the regional cache
 * (`@opennextjs/cloudflare/overrides/incremental-cache/*`) is the upgrade path.
 */
const config = defineCloudflareConfig({});

// `npm run build` IS the OpenNext build (so Workers Builds' default build command works);
// OpenNext must therefore call the plain Next build, not `npm run build`, or it recurses.
// Webpack, not Turbopack: the production build has used webpack since Netlify and it is the
// path OpenNext has supported longest.
config.buildCommand = "npm run build:next";

export default config;
