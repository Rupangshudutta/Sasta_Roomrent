import { MapPin } from "lucide-react";

import { exactLocationUrl } from "@/lib/maps";

/**
 * "Map" row for the people allowed to see a listing's exact spot: its owner, an admin, and a
 * tenant whose request was accepted (issue #64). Opens Google Maps in a new tab.
 */
export function ExactLocationRow({
  listing,
  emptyText = "No map location added",
}: {
  listing: {
    latitude: number | string | null;
    longitude: number | string | null;
    map_url: string | null;
  };
  emptyText?: string;
}) {
  const url = exactLocationUrl(listing);
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted text-xs font-medium tracking-wide uppercase">Map</dt>
      <dd>
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-primary inline-flex items-center gap-1 font-medium hover:underline"
          >
            <MapPin className="h-4 w-4" aria-hidden /> Open in Google Maps
          </a>
        ) : (
          <span className="text-muted">{emptyText}</span>
        )}
      </dd>
    </div>
  );
}
