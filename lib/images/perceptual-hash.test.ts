import { describe, expect, it } from "vitest";

import {
  dHashFromGreyscale,
  hammingDistance,
  isSamePhoto,
  parseHash,
  resizeByArea,
  SAME_PHOTO_MAX_DISTANCE,
  toGreyscale,
} from "./perceptual-hash";

/** A deterministic "photo": smooth shapes plus texture, sampled at any size. */
function scene(width: number, height: number, variant = 0): Float32Array {
  const grey = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const value =
        variant === 0
          ? 128 + 70 * Math.sin(u * 7 + v * 3) + 40 * Math.cos(v * 11) - 30 * u
          : 128 + 70 * Math.cos(u * 5 - v * 9) + 40 * Math.sin(u * 13) + 30 * v;
      grey[y * width + x] = Math.max(0, Math.min(255, value));
    }
  }
  return grey;
}

/** Pseudo-random noise of up to ±amount grey levels, like JPEG artefacts. */
function withNoise(grey: Float32Array, amount: number): Float32Array {
  let seed = 42;
  return grey.map((value) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return Math.max(0, Math.min(255, value + ((seed / 2 ** 31) * 2 - 1) * amount));
  });
}

describe("dHashFromGreyscale", () => {
  it("returns 16 hex characters", () => {
    expect(dHashFromGreyscale(scene(320, 240), 320, 240)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("gives the same photo the same hash at different sizes", () => {
    const big = dHashFromGreyscale(scene(1600, 1200), 1600, 1200);
    const small = dHashFromGreyscale(scene(256, 192), 256, 192);
    expect(hammingDistance(big, small)).toBeLessThanOrEqual(SAME_PHOTO_MAX_DISTANCE);
  });

  it("survives compression-like noise and a small brightness change", () => {
    const original = scene(400, 300);
    const brighter = withNoise(original, 6).map((v) => Math.min(255, v + 10));
    const distance = hammingDistance(
      dHashFromGreyscale(original, 400, 300),
      dHashFromGreyscale(brighter, 400, 300),
    );
    expect(distance).toBeLessThanOrEqual(SAME_PHOTO_MAX_DISTANCE);
  });

  it("tells different photos apart", () => {
    const distance = hammingDistance(
      dHashFromGreyscale(scene(400, 300, 0), 400, 300),
      dHashFromGreyscale(scene(400, 300, 1), 400, 300),
    );
    expect(distance).toBeGreaterThan(10);
  });

  it("gives no hash for a flat or blank image", () => {
    expect(dHashFromGreyscale(new Float32Array(64 * 48).fill(255), 64, 48)).toBeNull();
    expect(dHashFromGreyscale(new Float32Array(64 * 48).fill(120), 64, 48)).toBeNull();
    expect(dHashFromGreyscale(new Float32Array(0), 0, 0)).toBeNull();
  });
});

describe("resizeByArea", () => {
  it("averages the pixels each cell covers", () => {
    // 4x2 image: left half 0, right half 200 -> 2x1 gives [0, 200].
    const out = resizeByArea([0, 0, 200, 200, 0, 0, 200, 200], 4, 2, 2, 1);
    expect(Array.from(out)).toEqual([0, 200]);
  });

  it("handles cells that cover part of a pixel", () => {
    const out = resizeByArea([0, 90, 180], 3, 1, 2, 1);
    expect(out[0]).toBeCloseTo(30);
    expect(out[1]).toBeCloseTo(150);
  });
});

describe("toGreyscale", () => {
  it("weights red, green and blue by luma", () => {
    const grey = toGreyscale([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255], 3, 1);
    expect(grey[0]).toBeCloseTo(76.245);
    expect(grey[1]).toBeCloseTo(149.685);
    expect(grey[2]).toBeCloseTo(29.07);
  });
});

describe("parseHash and hammingDistance", () => {
  it("reads the browser's hex form and Postgres's bit form as the same value", () => {
    const hex = "0f0f0f0f33cc55aa";
    const bits = BigInt(`0x${hex}`).toString(2).padStart(64, "0");
    expect(parseHash(hex)).toBe(parseHash(bits));
    expect(hammingDistance(hex, bits)).toBe(0);
  });

  it("counts differing bits", () => {
    expect(hammingDistance("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(hammingDistance("0f0f0f0f33cc55aa", "0f0f0f0f33cc55a9")).toBe(2);
  });

  it("returns null for missing or malformed hashes", () => {
    expect(hammingDistance(null, "0000000000000000")).toBeNull();
    expect(hammingDistance("xyz", "0000000000000000")).toBeNull();
    expect(parseHash("0f0f")).toBeNull();
  });
});

describe("isSamePhoto", () => {
  it("matches within the threshold and ignores photos without a hash", () => {
    expect(isSamePhoto("0f0f0f0f33cc55aa", [null, "0f0f0f0f33cc55a9"])).toBe(true);
    expect(isSamePhoto("0f0f0f0f33cc55aa", [null, "f0f0f0f033cc55aa"])).toBe(false);
    expect(isSamePhoto(null, ["0f0f0f0f33cc55aa"])).toBe(false);
    expect(isSamePhoto("0f0f0f0f33cc55aa", [])).toBe(false);
  });
});
