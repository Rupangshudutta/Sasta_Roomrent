import { z } from "zod";

/**
 * Environment configuration, validated once at import time.
 *
 * Why: a missing or malformed variable should fail loudly at boot (or at the
 * first server request), not as a confusing runtime error deep inside a
 * feature. Splitting public from server keeps secrets out of client bundles:
 * Next.js only inlines variables prefixed with NEXT_PUBLIC_, and `serverEnv`
 * is guarded by `server-only` at its import site.
 */

const booleanFromString = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

/** atob exists in Node and browsers; this module is also bundled for the client. */
function isBase64Of32Bytes(value: string): boolean {
  try {
    return atob(value).length === 32;
  } catch {
    return false;
  }
}

const publicSchema = z.object({
  // No default on purpose: a literal localhost URL would be inlined into the client
  // bundle and the CI bundle scan treats that as a misconfiguration.
  NEXT_PUBLIC_SITE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  // Paysharp (UPI). Base URLs differ per merchant account (sandbox vs production) and come
  // from Paysharp onboarding, so they are configured, not hard-coded.
  PAYSHARP_API_BASE_URL: z.url().optional(),
  PAYSHARP_API_TOKEN: z.string().optional(),
  // Paysharp webhooks are not signed: this random token in the webhook URL keeps strangers
  // out, and every event is re-checked against Paysharp's order status API anyway.
  PAYSHARP_WEBHOOK_TOKEN: z.string().min(24).optional(),
  // Cashfree Payments (PG). The client secret also signs webhooks.
  CASHFREE_CLIENT_ID: z.string().optional(),
  CASHFREE_CLIENT_SECRET: z.string().optional(),
  CASHFREE_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
  // Zoho Payments (India). OAuth refresh token from a one-time consent by the account admin.
  ZOHO_PAYMENTS_ACCOUNT_ID: z.string().regex(/^\d+$/).optional(),
  ZOHO_PAYMENTS_API_KEY: z.string().optional(),
  ZOHO_OAUTH_CLIENT_ID: z.string().optional(),
  ZOHO_OAUTH_CLIENT_SECRET: z.string().optional(),
  ZOHO_OAUTH_REFRESH_TOKEN: z.string().optional(),
  ZOHO_WEBHOOK_SIGNING_KEY: z.string().optional(),
  ZOHO_PAYMENTS_TEST_MODE: booleanFromString,
  ZOHO_PAYMENTS_API_BASE_URL: z.url().default("https://payments.zoho.in/api/v1"),
  ZOHO_ACCOUNTS_URL: z.url().default("https://accounts.zoho.in"),
  // 32 random bytes, base64. Encrypts owners' bank account numbers (AES-256-GCM).
  PAYOUT_DATA_KEY: z
    .string()
    .refine(isBase64Of32Bytes, "must be 32 bytes, base64-encoded")
    .optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  NOTIFY_EMAIL: z.email().optional(),
  PAYMENTS_ENABLED: booleanFromString,
  // Logs one line per Supabase call with its duration (lib/supabase/timed-fetch.ts).
  SUPABASE_TIMING_LOG: booleanFromString,
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export type PublicEnv = z.infer<typeof publicSchema>;
export type ServerEnv = z.infer<typeof serverSchema>;

export class EnvValidationError extends Error {
  constructor(
    public readonly scope: "public" | "server",
    public readonly issues: string[],
  ) {
    super(`Invalid ${scope} environment: ${issues.join("; ")}`);
    this.name = "EnvValidationError";
  }
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
}

export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const result = publicSchema.safeParse(source);
  if (!result.success) throw new EnvValidationError("public", formatIssues(result.error));
  return result.data;
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverSchema.safeParse(source);
  if (!result.success) throw new EnvValidationError("server", formatIssues(result.error));
  return result.data;
}

/**
 * Names of server variables that are required for a given capability.
 * Used by /api/health to report what is missing without leaking values.
 */
export const capabilityRequirements = {
  database: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
  privilegedDatabase: ["SUPABASE_SECRET_KEY"],
  email: ["RESEND_API_KEY", "EMAIL_FROM"],
  paysharp: ["PAYSHARP_API_BASE_URL", "PAYSHARP_API_TOKEN", "PAYSHARP_WEBHOOK_TOKEN"],
  cashfree: ["CASHFREE_CLIENT_ID", "CASHFREE_CLIENT_SECRET"],
  zoho: [
    "ZOHO_PAYMENTS_ACCOUNT_ID",
    "ZOHO_PAYMENTS_API_KEY",
    "ZOHO_OAUTH_CLIENT_ID",
    "ZOHO_OAUTH_CLIENT_SECRET",
    "ZOHO_OAUTH_REFRESH_TOKEN",
    "ZOHO_WEBHOOK_SIGNING_KEY",
  ],
  payoutData: ["PAYOUT_DATA_KEY"],
} as const satisfies Record<string, readonly string[]>;

export type Capability = keyof typeof capabilityRequirements;

export function missingForCapability(
  capability: Capability,
  source: Record<string, string | undefined>,
): string[] {
  return capabilityRequirements[capability].filter((name) => !source[name]);
}
