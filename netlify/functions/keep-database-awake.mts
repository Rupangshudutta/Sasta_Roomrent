import { keepDatabaseAwake } from "../../lib/maintenance/keep-database-awake";

/**
 * Netlify scheduled function, kept only until the Cloudflare cut-over is confirmed; the
 * Cloudflare Cron Trigger in `worker.ts` runs the same ping. Delete with `netlify.toml`.
 */
export default async function keepDatabaseAwakeOnNetlify(): Promise<void> {
  await keepDatabaseAwake({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}

export const config = { schedule: "@daily" };
