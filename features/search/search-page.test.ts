import { describe, expect, it } from "vitest";

import { parseSearchPage } from "./search-page";

describe("parseSearchPage", () => {
  it("returns total and items from the function's JSON", () => {
    const item = { id: "a", title: "Room" };
    expect(parseSearchPage({ total: 7, items: [item] })).toEqual({ total: 7, items: [item] });
  });

  it("accepts an empty page", () => {
    expect(parseSearchPage({ total: 0, items: [] })).toEqual({ total: 0, items: [] });
  });

  it("falls back to the item count when total is missing or not a number", () => {
    expect(parseSearchPage({ items: [{ id: "a" }, { id: "b" }] })?.total).toBe(2);
    expect(parseSearchPage({ total: "x", items: [] })?.total).toBe(0);
  });

  it("rejects anything that is not the envelope", () => {
    expect(parseSearchPage(null)).toBeNull();
    expect(parseSearchPage([])).toBeNull();
    expect(parseSearchPage({ total: 1 })).toBeNull();
    expect(parseSearchPage("{}")).toBeNull();
  });
});
