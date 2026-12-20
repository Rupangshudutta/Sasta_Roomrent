#!/usr/bin/env node
/**
 * Copies every Storage object from one Supabase project to another, keeping the same paths, so
 * `property_photos.storage_path` stays valid after a project move (docs/supabase-region-move.md).
 * Existing objects in the target are overwritten. Used by the "Supabase region move" workflow.
 *
 * The keys are read from the environment and never printed:
 *
 *   OLD_SUPABASE_URL=https://<old-ref>.supabase.co OLD_SUPABASE_SECRET_KEY=sb_secret_... \
 *   NEW_SUPABASE_URL=https://<new-ref>.supabase.co NEW_SUPABASE_SECRET_KEY=sb_secret_... \
 *   node scripts/db/copy-storage.mjs [--bucket property-photos] [--dry-run | --verify]
 *
 *   OLD_SUPABASE_URL=... OLD_SUPABASE_SECRET_KEY=... \
 *   node scripts/db/copy-storage.mjs --backup-dir <dir>
 *
 * Without --bucket every bucket of the old project is handled. Target buckets must exist already
 * (migration 0010 creates `property-photos`).
 *   --dry-run      only prints the object count per bucket
 *   --verify       copies nothing; checks that the target holds exactly the same paths with the
 *                  same bytes (SHA-256) and content type
 *   --backup-dir   downloads every object of the old project into <dir>/<bucket>/<path> and writes
 *                  <dir>/manifest.json (path, size, content type, SHA-256); needs no NEW_* keys
 * Output names buckets and counts only, never object paths: CI logs of a public repo are readable
 * by anyone, and paths hold user ids.
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const flagValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const dryRun = args.includes("--dry-run");
const verify = args.includes("--verify");
const backupDir = flagValue("--backup-dir");
const onlyBucket = flagValue("--bucket");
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
const target = backupDir
  ? null
  : createClient(requireEnv("NEW_SUPABASE_URL"), requireEnv("NEW_SUPABASE_SECRET_KEY"), options);

/** Lists every object path under `prefix`, descending into folders (paths are owner/listing/file). */
async function listAll(client, bucket, prefix = "") {
  const paths = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage
      .from(bucket)
      .list(prefix, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`list in ${bucket}: ${error.message}`);
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      // Folders come back without an id; files have one.
      if (item.id === null) paths.push(...(await listAll(client, bucket, path)));
      else paths.push({ path, contentType: item.metadata?.mimetype ?? "application/octet-stream" });
    }
    if (data.length < 1000) break;
  }
  return paths;
}

async function download(client, bucket, path) {
  const { data, error } = await client.storage.from(bucket).download(path);
  if (error) throw new Error(`download from ${bucket}: ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Runs `work` over `items` with a small worker pool and returns the error messages. */
async function pool(items, label, work) {
  const failures = [];
  const queue = [...items];
  let done = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          await work(next);
        } catch (error) {
          failures.push(error instanceof Error ? error.message : String(error));
        }
        done += 1;
        if (done % 25 === 0 || done === items.length) {
          process.stdout.write(`${label} ${done}/${items.length}\n`);
        }
      }
    }),
  );
  return failures;
}

async function bucketNames() {
  if (onlyBucket) return [onlyBucket];
  const { data, error } = await source.storage.listBuckets();
  if (error) throw new Error(`list buckets: ${error.message}`);
  return data.map((bucket) => bucket.id).sort();
}

async function backupBucket(bucket, objects, manifest) {
  manifest[bucket] = [];
  const failures = await pool(objects, `${bucket}: saved`, async ({ path, contentType }) => {
    const bytes = await download(source, bucket, path);
    const file = join(backupDir, bucket, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
    manifest[bucket].push({ path, contentType, size: bytes.length, sha256: sha256(bytes) });
  });
  manifest[bucket].sort((a, b) => a.path.localeCompare(b.path));
  return failures.length === 0 ? true : report(bucket, failures);
}

async function verifyBucket(bucket, objects) {
  const targetObjects = await listAll(target, bucket);
  const targetByPath = new Map(targetObjects.map((object) => [object.path, object]));
  const sourcePaths = new Set(objects.map((object) => object.path));
  const missing = objects.filter((object) => !targetByPath.has(object.path)).length;
  const extra = targetObjects.filter((object) => !sourcePaths.has(object.path)).length;
  let different = 0;
  const failures = await pool(
    objects.filter((object) => targetByPath.has(object.path)),
    `${bucket}: checked`,
    async ({ path, contentType }) => {
      const [a, b] = await Promise.all([
        download(source, bucket, path),
        download(target, bucket, path),
      ]);
      if (sha256(a) !== sha256(b) || targetByPath.get(path).contentType !== contentType) {
        different += 1;
      }
    },
  );
  const ok = missing === 0 && extra === 0 && different === 0 && failures.length === 0;
  process.stdout.write(
    `${bucket}: old ${objects.length}, new ${targetObjects.length}, missing ${missing}, ` +
      `extra ${extra}, different ${different}, errors ${failures.length} -> ${ok ? "OK" : "MISMATCH"}\n`,
  );
  if (failures.length > 0) console.error(failures.join("\n"));
  return ok;
}

async function copyBucket(bucket, objects) {
  const failures = await pool(objects, `${bucket}: copied`, async ({ path, contentType }) => {
    const bytes = await download(source, bucket, path);
    const { error } = await target.storage
      .from(bucket)
      .upload(path, bytes, { contentType, upsert: true });
    if (error) throw new Error(`upload to ${bucket}: ${error.message}`);
  });
  return failures.length === 0 ? true : report(bucket, failures);
}

function report(bucket, failures) {
  console.error(`${bucket}: ${failures.length} failed:\n${failures.join("\n")}`);
  return false;
}

let ok = true;
const manifest = {};
for (const bucket of await bucketNames()) {
  const objects = await listAll(source, bucket);
  process.stdout.write(`${bucket}: ${objects.length} objects${dryRun ? " (dry run)" : ""}\n`);
  if (dryRun) continue;
  if (backupDir) ok = (await backupBucket(bucket, objects, manifest)) && ok;
  else if (verify) ok = (await verifyBucket(bucket, objects)) && ok;
  else ok = (await copyBucket(bucket, objects)) && ok;
}

if (backupDir) {
  await mkdir(backupDir, { recursive: true });
  await writeFile(join(backupDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}
if (!ok) process.exit(1);
process.stdout.write("done\n");
