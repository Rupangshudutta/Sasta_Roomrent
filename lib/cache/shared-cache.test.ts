import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { invalidateSharedCache, resetSharedCacheForTests, sharedCache } from "./shared-cache";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("sharedCache", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T00:00:00Z"));
    resetSharedCacheForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("serves repeat calls from memory while fresh", async () => {
    const fn = vi.fn(async (n: number) => n * 2);
    const cached = sharedCache(["t", "fresh"], fn, { ttlSeconds: 60 });

    expect(await cached(2)).toBe(4);
    vi.advanceTimersByTime(59_000);
    expect(await cached(2)).toBe(4);
    expect(fn).toHaveBeenCalledTimes(1);

    expect(await cached(3)).toBe(6);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("shares one in-flight load between concurrent callers", async () => {
    const gate = deferred<string>();
    const fn = vi.fn(() => gate.promise);
    const cached = sharedCache(["t", "inflight"], fn, { ttlSeconds: 60 });

    const a = cached();
    const b = cached();
    gate.resolve("value");
    expect(await Promise.all([a, b])).toEqual(["value", "value"]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("never caches an error", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce("ok");
    const cached = sharedCache(["t", "error"], fn, { ttlSeconds: 60 });

    await expect(cached()).rejects.toThrow("down");
    expect(await cached()).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("serves a stale value once while refreshing in the background", async () => {
    let version = 1;
    const fn = vi.fn(async () => `v${version}`);
    const cached = sharedCache(["t", "swr"], fn, { ttlSeconds: 60 });

    expect(await cached()).toBe("v1");
    version = 2;
    vi.advanceTimersByTime(61_000);
    expect(await cached()).toBe("v1"); // stale, refresh started
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    expect(await cached()).toBe("v2");
  });

  it("refetches before answering once a value is too old to serve", async () => {
    let version = 1;
    const fn = vi.fn(async () => `v${version}`);
    const cached = sharedCache(["t", "expired"], fn, { ttlSeconds: 60 });

    await cached();
    version = 2;
    vi.advanceTimersByTime(121_000);
    expect(await cached()).toBe("v2");
  });

  it("keeps the stale value when a background refresh fails", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce("v1")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce("v3");
    const cached = sharedCache(["t", "swr-error"], fn, { ttlSeconds: 60 });

    await cached();
    vi.advanceTimersByTime(61_000);
    expect(await cached()).toBe("v1");
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    expect(await cached()).toBe("v1"); // still stale; starts another refresh
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(3));
    expect(await cached()).toBe("v3");
  });

  it("drops tagged entries on invalidation and ignores loads that started before it", async () => {
    let version = 1;
    const fn = vi.fn(async () => `v${version}`);
    const tagged = sharedCache(["t", "tagged"], fn, { ttlSeconds: 300, tags: ["public-data"] });
    const other = vi.fn(async () => "untouched");
    const untagged = sharedCache(["t", "untagged"], other, { ttlSeconds: 300 });

    await tagged();
    await untagged();
    version = 2;
    invalidateSharedCache("public-data");
    vi.advanceTimersByTime(1);
    expect(await tagged()).toBe("v2");
    await untagged();
    expect(other).toHaveBeenCalledTimes(1);

    // A load already running when the data changes must not be stored.
    const gate = deferred<string>();
    const slow = vi.fn(() => gate.promise);
    const slowCached = sharedCache(["t", "slow"], slow, { ttlSeconds: 300, tags: ["public-data"] });
    const pending = slowCached();
    vi.advanceTimersByTime(1);
    invalidateSharedCache("public-data");
    gate.resolve("old");
    expect(await pending).toBe("old");
    vi.advanceTimersByTime(1);
    slow.mockResolvedValueOnce("new");
    expect(await slowCached()).toBe("new");
  });

  it("evicts the oldest entries beyond its size bound", async () => {
    const fn = vi.fn(async (n: number) => n);
    const cached = sharedCache(["t", "bound"], fn, { ttlSeconds: 300 });

    for (let i = 0; i < 201; i += 1) await cached(i);
    expect(fn).toHaveBeenCalledTimes(201);
    await cached(200);
    expect(fn).toHaveBeenCalledTimes(201);
    await cached(0);
    expect(fn).toHaveBeenCalledTimes(202);
  });
});
