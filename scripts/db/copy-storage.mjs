#!/usr/bin/env node
/**
 * Copies every object of a Storage bucket from one Supabase project to another, keeping the
 * same paths, so `property_photos.storage_path` stays valid after a project move
 * (docs/supabase-region-move.md). Existing objects in the target are overwritten.
 *
 * Run it on your own machine; the keys are read from the environment and never printed:
 *
 *   OLD_SUPABASE_URL=https://<old-ref>.supabase.co OLD_SUPABASE_SECRET_KEY=sb_secret_... \
 *   NEW_SUPABASE_URL=https://<new-ref>.supabase.co NEW_SUPABASE_SECRET_KEY=sb_secret_... \
 *   node scripts/db/copy-storage.mjs [--bucket property-photos] [--dry-run]
 *
 * The target bucket must exist already (migration 0010 creates `property-photos`).
 */
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const bucketFlag = args.indexOf("--bucket");
const bucket = bucketFlag >= 0 ? args[bucketFlag + 1] : "property-photos";
const CONCURRENCY = 4;

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}.`);
    process.exit(1);
  }
  return value;
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const source = createClient(
  requireEnv("OLD_SUPABASE_URL"),
  requireEnv("OLD_SUPABASE_SECRET_KEY"),
  options,
);
const target = createClient(
  requireEnv("NEW_SUPABASE_URL"),
  requireEnv("NEW_SUPABASE_SECRET_KEY"),
  options,
);

/** Lists every object path under `prefix`, descending into folders (paths are owner/listing/file). */
async function listAll(prefix = "") {
  const paths = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await source.storage
      .from(bucket)
      .list(prefix, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`list ${prefix || "/"}: ${error.message}`);
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      // Folders come back without an id; files have one.
      if (item.id === null) paths.push(...(await listAll(path)));
      else paths.push({ path, contentType: item.metadata?.mimetype ?? "application/octet-stream" });
    }
    if (data.length < 1000) break;
  }
  return paths;
}

async function copy({ path, contentType }) {
  const { data, error } = await source.storage.from(bucket).download(path);
  if (error) throw new Error(`download ${path}: ${error.message}`);
  const { error: uploadError } = await target.storage
    .from(bucket)
    .upload(path, data, { contentType, upsert: true });
  if (uploadError) throw new Error(`upload ${path}: ${uploadError.message}`);
}

const objects = await listAll();
process.stdout.write(`${objects.length} objects in "${bucket}"${dryRun ? " (dry run)" : ""}\n`);
if (dryRun) process.exit(0);

let done = 0;
const failures = [];
const queue = [...objects];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        await copy(next);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
      done += 1;
      if (done % 25 === 0 || done === objects.length) {
        process.stdout.write(`copied ${done}/${objects.length}\n`);
      }
    }
  }),
);

if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.join("\n")}`);
  process.exit(1);
}
process.stdout.write("done\n");
