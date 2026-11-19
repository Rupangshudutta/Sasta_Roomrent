import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * OpenNext Cloudflare adapter config.
 *
 * No incremental cache override yet: almost every page is dynamic (it reads the Supabase
 * session cookie), so the only ISR route is `app/sitemap.ts` (revalidate 3600), which is then
 * served as built until the next deploy. Add the R2 incremental cache
 * (`@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache`) once an R2
 * bucket exists if hourly sitemap refresh matters.
 */
const config = defineCloudflareConfig({});

// `npm run build` IS the OpenNext build (so Workers Builds' default build command works);
// OpenNext must therefore call the plain Next build, not `npm run build`, or it recurses.
// Webpack, not Turbopack: the production build has used webpack since Netlify and it is the
// path OpenNext has supported longest.
config.buildCommand = "npm run build:next";

export default config;
