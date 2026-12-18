import { compressImage } from "@/lib/images/compress-image";
import { isSamePhoto } from "@/lib/images/perceptual-hash";
import { createClient } from "@/lib/supabase/client";
import { PROPERTY_PHOTOS_BUCKET } from "@/lib/supabase/storage";

import { registerPhotoAction } from "./owner-actions";
import { photoRules } from "./schema";

export type PhotoUploadResult =
  { ok: true; phash: string | null } | { ok: false; error: string; duplicate?: boolean };
type PhotoTarget = { ownerId: string; propertyId: string };

export const duplicatePhotoMessage = "This photo is already in this listing.";

/** Why a picked file cannot be used, or null when it is fine. Checked before any upload work. */
export function photoFileError(file: File): string | null {
  if (!(photoRules.acceptedTypes as readonly string[]).includes(file.type)) {
    return "Only JPG, PNG or WebP images are allowed.";
  }
  if (file.size > photoRules.maxSourceBytes) return "Each photo must be under 5 MB.";
  return null;
}

/**
 * Browser-side photo pipeline shared by the photo manager and the new-listing
 * form: validate → compress (and fingerprint) → skip if it is the same photo as
 * one already in the listing → upload straight to Supabase Storage under
 * `owner/property/` (the storage policy checks that path) → register the row.
 *
 * `knownHashes` are the fingerprints of photos already in the listing. The
 * browser check only saves a wasted upload; the database trigger from
 * migration 0027 is what actually enforces it.
 */
export async function uploadListingPhoto(
  file: File,
  target: PhotoTarget,
  onUploading?: () => void,
  knownHashes: readonly (string | null)[] = [],
): Promise<PhotoUploadResult> {
  const invalid = photoFileError(file);
  if (invalid) return { ok: false, error: invalid };

  const compressed = await compressImage(file, {
    maxEdge: photoRules.maxEdge,
    targetBytes: photoRules.targetBytes,
  });
  if (isSamePhoto(compressed.phash, knownHashes)) {
    return { ok: false, error: duplicatePhotoMessage, duplicate: true };
  }
  const ext = compressed.compressed ? "jpg" : extensionFor(file.type);
  const storagePath = `${target.ownerId}/${target.propertyId}/${crypto.randomUUID()}.${ext}`;

  onUploading?.();
  const { error: uploadError } = await createClient()
    .storage.from(PROPERTY_PHOTOS_BUCKET)
    .upload(storagePath, compressed.blob, {
      contentType: compressed.compressed ? "image/jpeg" : file.type,
      cacheControl: "31536000",
      upsert: false,
    });
  if (uploadError) return { ok: false, error: friendlyStorageError(uploadError.message) };

  const result = await registerPhotoAction({
    propertyId: target.propertyId,
    storagePath,
    width: compressed.width || 1,
    height: compressed.height || 1,
    bytes: compressed.bytes,
    phash: compressed.phash,
  });
  if (result.ok) return { ok: true, phash: compressed.phash };
  // The database trigger caught a duplicate the browser check could not see
  // (for example a photo added from another tab a moment ago).
  return { ok: false, error: result.message, duplicate: result.message === duplicatePhotoMessage };
}

/**
 * Uploads one file at a time. registerPhotoAction picks the cover and sort
 * order from the current photo count, so parallel uploads to an empty listing
 * all claim to be the cover and all but one hit the one-cover unique index.
 * Each uploaded photo's fingerprint joins `existingHashes`, so the same photo
 * picked twice in one batch is refused the second time.
 */
export async function uploadListingPhotos(
  files: readonly File[],
  target: PhotoTarget,
  onProgress?: (index: number, phase: "uploading" | PhotoUploadResult) => void,
  existingHashes: readonly (string | null)[] = [],
): Promise<PhotoUploadResult[]> {
  const results: PhotoUploadResult[] = [];
  const known = [...existingHashes];
  for (const [index, file] of files.entries()) {
    const result = await uploadListingPhoto(
      file,
      target,
      () => onProgress?.(index, "uploading"),
      known,
    );
    if (result.ok) known.push(result.phash);
    onProgress?.(index, result);
    results.push(result);
  }
  return results;
}

function extensionFor(type: string) {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return "jpg";
}

function friendlyStorageError(message: string) {
  if (/row-level security|policy|unauthorized|403/i.test(message))
    return "You are not allowed to upload to this listing.";
  if (/exceeded|size/i.test(message)) return "The file is too large.";
  if (/mime|type/i.test(message)) return "Unsupported image type.";
  return "Upload failed. Please try again.";
}
