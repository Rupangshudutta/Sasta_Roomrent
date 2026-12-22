/**
 * Google Maps links for listings (issue #64).
 *
 * Owners give either a Google Maps link they copied, or their phone's location (latitude and
 * longitude). Only Google Maps links are accepted: the same pattern is a check constraint in
 * migration 0040, so a listing can never send visitors to another site.
 */
export const GOOGLE_MAPS_URL =
  /^https:\/\/(maps\.app\.goo\.gl\/|goo\.gl\/maps\/|(www\.)?google\.(com|co\.in)\/maps|maps\.google\.(com|co\.in)\/)[^\s<>"]*$/;

export const MAP_URL_MAX = 500;

export function isGoogleMapsUrl(value: string): boolean {
  return value.length <= MAP_URL_MAX && GOOGLE_MAPS_URL.test(value);
}

const searchBase = "https://www.google.com/maps/search/?api=1&query=";

/** A pin at exact coordinates. */
export function pinUrl(latitude: number, longitude: number): string {
  return `${searchBase}${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}

/** A search for the area only (locality, city, pincode), safe to show to anyone. */
export function areaUrl(parts: Array<string | null | undefined>): string {
  return searchBase + encodeURIComponent(parts.filter(Boolean).join(", "));
}

/**
 * The exact location of a listing, or null when the owner gave none. Coordinates win over a
 * pasted link because they are what the owner's phone measured.
 */
export function exactLocationUrl(listing: {
  latitude: number | string | null;
  longitude: number | string | null;
  map_url: string | null;
}): string | null {
  if (listing.latitude !== null && listing.longitude !== null) {
    const lat = Number(listing.latitude);
    const lng = Number(listing.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return pinUrl(lat, lng);
  }
  return listing.map_url && isGoogleMapsUrl(listing.map_url) ? listing.map_url : null;
}
