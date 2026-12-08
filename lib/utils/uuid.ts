const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True for the 8-4-4-4-12 hex shape Postgres accepts as `uuid`. Checks the shape only, not the
 * RFC version/variant bits, because seeded and demo rows use ids such as 1111…-…
 * Use it to reject a route param before it reaches the database, where a malformed value
 * would fail the uuid cast (22P02) instead of simply matching nothing.
 */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
