import { after } from "next/server";

/**
 * Cross-request cache, in this server instance's memory, for data that is identical for every
 * visitor: reference data, listing stats, featured listings.
 *
 * Why not `unstable_cache`: on Cloudflare (OpenNext) it needs an incremental-cache store, and
 * none is configured, so OpenNext's default "dummy" store cached nothing and every page view
 * paid 0.3-0.45 s per query to Supabase. R2 is not enabled on the account and the Cache API
 * does nothing on *.workers.dev, so the zero-infrastructure store is the Worker isolate's own
 * memory: an isolate serves many requests in a row, so most page views reuse a recent result.
 * Under `next dev` / `next start` the same code runs in the Node process.
 *
 * Semantics:
 * - A value is fresh for `ttlSeconds`. For another `ttlSeconds` after that it is still served
 *   while one background refresh runs (stale-while-revalidate); older values are refetched
 *   before answering.
 * - Concurrent misses for the same key share one in-flight load.
 * - Errors are never cached: a failed load rejects for its callers, and a failed background
 *   refresh keeps the stale value until it ages out.
 * - `invalidateSharedCache(tag)` drops matching entries in THIS instance at once and makes
 *   loads that were already running discard their result. Other isolates converge within
 *   their TTL, which is fine for data that admins edit a few times a month.
 * - Values are shared between requests: treat them as read-only.
 */

type Entry = { value: unknown; storedAt: number; tags: readonly string[] };
type Load = { promise: Promise<unknown>; startedAt: number; tags: readonly string[] };

const MAX_ENTRIES = 200;
const entries = new Map<string, Entry>();
const loads = new Map<string, Load>();
const invalidatedAt = new Map<string, number>();

export type SharedCacheOptions = {
  ttlSeconds: number;
  tags?: readonly string[];
};

export function sharedCache<Args extends unknown[], T>(
  keyParts: readonly string[],
  fn: (...args: Args) => Promise<T>,
  { ttlSeconds, tags = [] }: SharedCacheOptions,
): (...args: Args) => Promise<T> {
  const ttlMs = ttlSeconds * 1000;
  const prefix = keyParts.join(":");

  return async (...args: Args): Promise<T> => {
    const key = `${prefix}:${JSON.stringify(args)}`;
    const entry = entries.get(key);
    const age = entry ? Date.now() - entry.storedAt : Number.POSITIVE_INFINITY;

    if (entry && age < ttlMs) return entry.value as T;
    if (entry && age < 2 * ttlMs) {
      if (!loads.has(key)) load(key, () => fn(...args), tags).catch(() => undefined);
      return entry.value as T;
    }
    return load(key, () => fn(...args), tags);
  };
}

/** Drops every entry carrying `tag` and discards results of loads already in flight. */
export function invalidateSharedCache(tag: string): void {
  invalidatedAt.set(tag, Date.now());
  for (const [key, entry] of entries) {
    if (entry.tags.includes(tag)) entries.delete(key);
  }
  for (const [key, pending] of loads) {
    if (pending.tags.includes(tag)) loads.delete(key);
  }
}

/** Test helper: forget everything. */
export function resetSharedCacheForTests(): void {
  entries.clear();
  loads.clear();
  invalidatedAt.clear();
}

function load<T>(key: string, run: () => Promise<T>, tags: readonly string[]): Promise<T> {
  const pending = loads.get(key);
  if (pending) return pending.promise as Promise<T>;

  const startedAt = Date.now();
  const promise = run().then(
    (value) => {
      if (loads.get(key)?.promise === promise) loads.delete(key);
      const stale = tags.some((tag) => (invalidatedAt.get(tag) ?? -1) >= startedAt);
      if (!stale) store(key, { value, storedAt: Date.now(), tags });
      return value;
    },
    (error: unknown) => {
      if (loads.get(key)?.promise === promise) loads.delete(key);
      throw error;
    },
  );
  loads.set(key, { promise, startedAt, tags });
  // Other requests may await this load, but on Workers its fetch belongs to the request that
  // started it. Keeping it alive past that request (also for background refreshes) means a
  // disconnecting client cannot cancel a load that someone else is waiting for.
  runInBackground(promise.catch(() => undefined));
  return promise;
}

function store(key: string, entry: Entry): void {
  entries.delete(key); // re-insert so Map order approximates least recently stored
  entries.set(key, entry);
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/**
 * Keeps a load alive after the response is sent (`after` maps to the Worker's
 * `waitUntil` on Cloudflare). Outside a request scope, e.g. in unit tests, the promise simply
 * runs on its own.
 */
function runInBackground(promise: Promise<unknown>): void {
  try {
    after(promise);
  } catch {
    // Not inside a request: nothing to keep alive.
  }
}
