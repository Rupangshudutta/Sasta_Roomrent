/**
 * Small JSON client for the gateway REST APIs: a timeout on every call, and a typed
 * error that keeps the HTTP status and the gateway's own error code (never the body,
 * which can echo customer details) so callers can log something useful.
 */
const DEFAULT_TIMEOUT_MS = 10_000;

export class GatewayHttpError extends Error {
  constructor(
    public readonly gateway: string,
    public readonly status: number,
    public readonly gatewayCode: string | null,
    message: string,
  ) {
    super(message);
    this.name = "GatewayHttpError";
  }
}

type JsonObject = Record<string, unknown>;

type RequestInit = { method: "GET" | "POST"; headers: Record<string, string>; body?: string };

/** A JSON object response (the usual shape). */
export async function requestJson(
  gateway: string,
  url: string,
  init: RequestInit,
): Promise<JsonObject> {
  const value = await request(gateway, url, init);
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new GatewayHttpError(gateway, 200, null, `${gateway} answered with unexpected JSON`);
  return value as JsonObject;
}

/** A JSON array response (Cashfree's payments list), as objects only. */
export async function requestJsonArray(
  gateway: string,
  url: string,
  init: RequestInit,
): Promise<JsonObject[]> {
  const value = await request(gateway, url, init);
  if (!Array.isArray(value))
    throw new GatewayHttpError(gateway, 200, null, `${gateway} answered with unexpected JSON`);
  return value.filter(
    (x): x is JsonObject => x !== null && typeof x === "object" && !Array.isArray(x),
  );
}

async function request(gateway: string, url: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method,
      headers: { accept: "application/json", ...init.headers },
      body: init.body,
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown";
    throw new GatewayHttpError(gateway, 0, null, `${gateway} request failed (${reason})`);
  }

  const text = await response.text();
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = undefined;
  }

  if (!response.ok || json === undefined) {
    const code =
      json !== null && typeof json === "object" && !Array.isArray(json)
        ? ((json as JsonObject).errorCode ??
          (json as JsonObject).code ??
          (json as JsonObject).type ??
          null)
        : null;
    throw new GatewayHttpError(
      gateway,
      response.status,
      code === null || code === undefined ? null : String(code),
      `${gateway} answered HTTP ${response.status}`,
    );
  }
  return json;
}

/** Reads `obj.key` as a non-empty string (numbers are converted), or null. */
export function str(obj: unknown, key: string): string | null {
  if (obj === null || typeof obj !== "object") return null;
  const value = (obj as JsonObject)[key];
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** Reads `obj.key` as an object, or null. */
export function obj(value: unknown, key: string): JsonObject | null {
  if (value === null || typeof value !== "object") return null;
  const inner = (value as JsonObject)[key];
  return inner !== null && typeof inner === "object" && !Array.isArray(inner)
    ? (inner as JsonObject)
    : null;
}

/** Reads `obj.key` as an array of objects (anything else becomes []). */
export function arr(value: unknown, key: string): JsonObject[] {
  if (value === null || typeof value !== "object") return [];
  const inner = (value as JsonObject)[key];
  return Array.isArray(inner)
    ? inner.filter((x): x is JsonObject => x !== null && typeof x === "object" && !Array.isArray(x))
    : [];
}
