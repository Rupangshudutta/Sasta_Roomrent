/**
 * Perceptual image hash (dHash) used to spot the same photo uploaded twice.
 *
 * dHash shrinks the image to 9x8 grey levels and records, for each of the 8
 * rows, whether each pixel is brighter than its right-hand neighbour: 64 bits.
 * Resizing and JPEG re-compression barely move those gradients, so the same
 * photo keeps (almost) the same hash even after our own browser compression,
 * while different photos land about 32 bits apart. Two hashes are compared by
 * Hamming distance (the number of differing bits).
 *
 * The pure functions here run anywhere (unit-tested in Node). `canvasDHash`
 * needs a browser canvas.
 */

export const DHASH_COLUMNS = 9;
export const DHASH_ROWS = 8;

/**
 * At or below this distance two photos count as the same photo inside one
 * listing. Must match `property_photos_reject_near_duplicate` in migration 0027.
 */
export const SAME_PHOTO_MAX_DISTANCE = 4;

/**
 * Below this spread of grey levels (0-255) across the 9x8 grid the image is
 * treated as flat: a blank canvas (anti-fingerprinting browsers can return
 * one) or a featureless wall. Its hash would be all zeros and would match
 * every other flat image, so it gets no hash at all.
 */
const MIN_GREY_SPREAD = 3;

/** Grey levels (Rec. 601 luma) from RGBA pixel data, one value per pixel. */
export function toGreyscale(rgba: ArrayLike<number>, width: number, height: number): Float32Array {
  const grey = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    grey[i] = 0.299 * rgba[o]! + 0.587 * rgba[o + 1]! + 0.114 * rgba[o + 2]!;
  }
  return grey;
}

/**
 * Area-average resample: every output cell is the mean of the source pixels it
 * covers, weighted by overlap. Doing this ourselves (instead of letting the
 * browser scale to 9x8) keeps the hash the same across browsers, whose
 * downscaling filters differ.
 */
export function resizeByArea(
  src: ArrayLike<number>,
  width: number,
  height: number,
  outWidth: number,
  outHeight: number,
): Float32Array {
  const out = new Float32Array(outWidth * outHeight);
  const xScale = width / outWidth;
  const yScale = height / outHeight;
  for (let oy = 0; oy < outHeight; oy++) {
    const y0 = oy * yScale;
    const y1 = y0 + yScale;
    for (let ox = 0; ox < outWidth; ox++) {
      const x0 = ox * xScale;
      const x1 = x0 + xScale;
      let sum = 0;
      let weight = 0;
      for (let y = Math.floor(y0); y < Math.min(height, Math.ceil(y1)); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.min(width, Math.ceil(x1)); x++) {
          const wx = Math.min(x + 1, x1) - Math.max(x, x0);
          sum += src[y * width + x]! * wx * wy;
          weight += wx * wy;
        }
      }
      out[oy * outWidth + ox] = weight > 0 ? sum / weight : 0;
    }
  }
  return out;
}

/**
 * dHash of a greyscale image as 16 lowercase hex characters, or null when the
 * image is too flat to fingerprint (see MIN_GREY_SPREAD).
 */
export function dHashFromGreyscale(
  grey: ArrayLike<number>,
  width: number,
  height: number,
): string | null {
  if (width < 1 || height < 1) return null;
  const small = resizeByArea(grey, width, height, DHASH_COLUMNS, DHASH_ROWS);
  let min = Infinity;
  let max = -Infinity;
  for (const value of small) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (max - min < MIN_GREY_SPREAD) return null;

  let bits = 0n;
  for (let row = 0; row < DHASH_ROWS; row++) {
    for (let col = 0; col < DHASH_COLUMNS - 1; col++) {
      const left = small[row * DHASH_COLUMNS + col]!;
      const right = small[row * DHASH_COLUMNS + col + 1]!;
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

/**
 * Reads a hash in either form we meet: 16 hex characters (what the browser
 * computes) or 64 "0"/"1" characters (how Postgres returns a `bit(64)`).
 * Returns null for anything else.
 */
export function parseHash(value: string | null | undefined): bigint | null {
  if (!value) return null;
  if (/^[0-9a-f]{16}$/i.test(value)) return BigInt(`0x${value}`);
  if (/^[01]{64}$/.test(value)) return BigInt(`0b${value}`);
  return null;
}

/** Number of differing bits between two hashes, or null if either is missing or malformed. */
export function hammingDistance(
  a: string | null | undefined,
  b: string | null | undefined,
): number | null {
  const x = parseHash(a);
  const y = parseHash(b);
  if (x === null || y === null) return null;
  let diff = x ^ y;
  let count = 0;
  while (diff > 0n) {
    count += Number(diff & 1n);
    diff >>= 1n;
  }
  return count;
}

/** True when `hash` is within SAME_PHOTO_MAX_DISTANCE of any of `others`. */
export function isSamePhoto(
  hash: string | null | undefined,
  others: readonly (string | null | undefined)[],
): boolean {
  return others.some((other) => {
    const distance = hammingDistance(hash, other);
    return distance !== null && distance <= SAME_PHOTO_MAX_DISTANCE;
  });
}

/** Working size for the browser step: big enough to average well, small enough to be quick. */
const SAMPLE_EDGE = 256;

/**
 * dHash of whatever is drawn on `source` (browser only). The image is first
 * drawn at most 256px on its longest edge, then area-averaged in JS. Returns
 * null if the canvas cannot be read (for example a tainted or blocked canvas).
 */
export function canvasDHash(source: HTMLCanvasElement): string | null {
  try {
    const scale = Math.min(1, SAMPLE_EDGE / Math.max(source.width, source.height));
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const sample = document.createElement("canvas");
    sample.width = width;
    sample.height = height;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    return dHashFromGreyscale(toGreyscale(data, width, height), width, height);
  } catch {
    return null;
  }
}
