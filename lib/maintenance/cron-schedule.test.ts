import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// worker.ts picks the job by the cron string Cloudflare passes in, so the strings in
// wrangler.jsonc and worker.ts must stay identical, or the hourly cleanup (#36) never runs.
const root = join(__dirname, "..", "..");
const wrangler = readFileSync(join(root, "wrangler.jsonc"), "utf8");
const worker = readFileSync(join(root, "worker.ts"), "utf8");

describe("Cron Triggers", () => {
  it("schedules the hourly cron that worker.ts dispatches on", () => {
    const hourly = /const HOURLY_CRON = "([^"]+)"/.exec(worker)?.[1];
    expect(hourly).toBe("30 * * * *");
    const crons = /"crons":\s*\[([^\]]*)\]/.exec(wrangler)?.[1] ?? "";
    expect(crons).toContain(`"${hourly}"`);
    expect(crons).toContain('"0 0 * * *"');
  });
});
