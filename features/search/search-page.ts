import type { ListingCard } from "@/features/listings/queries";

export type SearchPage = { total: number; items: ListingCard[] };

/**
 * search_listing_cards() (migration 0025) returns `jsonb` ({ total, items }), which the type
 * generator can only call Json. This guards the envelope; the item shape is listingCardSelect's
 * and supabase/tests/130_search_listing_cards.sql keeps the two in sync.
 */
export function parseSearchPage(data: unknown): SearchPage | null {
  if (typeof data !== "object" || data === null) return null;
  const { total, items } = data as { total?: unknown; items?: unknown };
  if (!Array.isArray(items)) return null;
  const count = Number(total);
  return { total: Number.isFinite(count) ? count : items.length, items: items as ListingCard[] };
}
