import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Field encryption for owners' bank account numbers: AES-256-GCM with a random 96-bit IV.
 * The owner id is bound in as additional authenticated data, so a ciphertext copied onto
 * another owner's row fails to decrypt instead of paying the wrong person.
 *
 * Format: `v1:<iv base64>:<ciphertext + 16-byte tag, base64>`. The version prefix leaves room
 * to rotate the key or the algorithm later without guessing which rows use what.
 */
const VERSION = "v1";
const TAG_BYTES = 16;

function keyBytes(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== 32) throw new Error("PAYOUT_DATA_KEY must be 32 bytes, base64-encoded.");
  return key;
}

export function encryptField(plain: string, keyBase64: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(keyBase64), iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const sealed = Buffer.concat([cipher.update(plain, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return `${VERSION}:${iv.toString("base64")}:${sealed.toString("base64")}`;
}

export function decryptField(sealedValue: string, keyBase64: string, context: string): string {
  const [version, ivPart, dataPart] = sealedValue.split(":");
  if (version !== VERSION || !ivPart || !dataPart) throw new Error("Unknown ciphertext format.");
  const data = Buffer.from(dataPart, "base64");
  if (data.length <= TAG_BYTES) throw new Error("Ciphertext is too short.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyBytes(keyBase64),
    Buffer.from(ivPart, "base64"),
  );
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(data.subarray(data.length - TAG_BYTES));
  return Buffer.concat([
    decipher.update(data.subarray(0, data.length - TAG_BYTES)),
    decipher.final(),
  ]).toString("utf8");
}

/** "XXXXXX6789" style display for any account number. */
export function maskAccountNumber(last4: string): string {
  return `XXXXXX${last4}`;
}
