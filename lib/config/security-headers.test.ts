import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { securityHeaders } from "./security-headers";

/** Headers listed under the `/*` rule of public/_headers. */
function staticAssetHeaders(): Map<string, string> {
  const text = readFileSync(join(process.cwd(), "public", "_headers"), "utf8");
  const headers = new Map<string, string>();
  let inCatchAll = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      inCatchAll = line.trim() === "/*";
      continue;
    }
    if (!inCatchAll) continue;
    const separator = line.indexOf(":");
    headers.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return headers;
}

describe("security headers", () => {
  it("public/_headers repeats exactly the headers next.config.ts sends", () => {
    const expected = new Map<string, string>(securityHeaders.map((h) => [h.key, h.value]));
    expect(staticAssetHeaders()).toEqual(expected);
  });
});
