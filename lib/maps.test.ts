import { describe, expect, it } from "vitest";

import { areaUrl, exactLocationUrl, isGoogleMapsUrl, pinUrl } from "./maps";

describe("isGoogleMapsUrl", () => {
  it("accepts the links Google Maps shares", () => {
    for (const url of [
      "https://maps.app.goo.gl/AbCdEf123",
      "https://goo.gl/maps/xyz789",
      "https://www.google.com/maps/place/Baner,+Pune/@18.559,73.786,15z",
      "https://google.co.in/maps?q=18.559,73.786",
      "https://maps.google.com/?q=18.559,73.786",
    ])
      expect(isGoogleMapsUrl(url)).toBe(true);
  });

  it("refuses other sites, look-alikes, plain http and script links", () => {
    for (const url of [
      "https://evil.example/maps",
      "https://maps.app.goo.gl.evil.example/x",
      "http://maps.app.goo.gl/AbC",
      "javascript:alert(1)",
      "https://www.google.com/search?q=room",
      "https://maps.app.goo.gl/a b",
      `https://maps.app.goo.gl/${"a".repeat(600)}`,
    ])
      expect(isGoogleMapsUrl(url)).toBe(false);
  });
});

describe("map links", () => {
  it("builds a pin and an area search", () => {
    expect(pinUrl(18.5590123, 73.786)).toBe(
      "https://www.google.com/maps/search/?api=1&query=18.559012,73.786000",
    );
    expect(areaUrl(["Baner", "Pune", null, "411045"])).toBe(
      "https://www.google.com/maps/search/?api=1&query=Baner%2C%20Pune%2C%20411045",
    );
  });

  it("prefers coordinates, falls back to a valid link, else nothing", () => {
    expect(
      exactLocationUrl({ latitude: "18.5", longitude: "73.8", map_url: "https://goo.gl/maps/x" }),
    ).toBe(pinUrl(18.5, 73.8));
    expect(
      exactLocationUrl({ latitude: null, longitude: null, map_url: "https://goo.gl/maps/x" }),
    ).toBe("https://goo.gl/maps/x");
    expect(
      exactLocationUrl({ latitude: null, longitude: null, map_url: "https://evil.example" }),
    ).toBeNull();
    expect(exactLocationUrl({ latitude: null, longitude: null, map_url: null })).toBeNull();
  });
});
