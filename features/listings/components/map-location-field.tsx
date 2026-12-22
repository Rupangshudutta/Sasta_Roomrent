"use client";

import { LocateFixed, MapPin, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { InputField } from "@/components/ui/field";
import { MAP_URL_MAX, pinUrl } from "@/lib/maps";

/**
 * Google Maps location for a listing (issue #64). The owner either pastes the link Google Maps
 * gives them (Share → Copy link), or, standing at the property, uses the phone's location. The
 * coordinates go in hidden fields; the server keeps only Google Maps links (schema + 0040).
 */
export function MapLocationField({
  defaultUrl,
  defaultLatitude,
  defaultLongitude,
  errors,
}: {
  defaultUrl: string | null;
  defaultLatitude: number | null;
  defaultLongitude: number | null;
  errors?: string[];
}) {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    defaultLatitude !== null && defaultLongitude !== null
      ? { lat: defaultLatitude, lng: defaultLongitude }
      : null,
  );
  const [url, setUrl] = useState(defaultUrl ?? "");
  const [status, setStatus] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  function useMyLocation() {
    if (!("geolocation" in navigator)) {
      setStatus("This browser cannot share its location. Paste a Google Maps link instead.");
      return;
    }
    setLocating(true);
    setStatus(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setCoords({ lat, lng });
        setUrl(pinUrl(lat, lng));
        setStatus(
          `Location saved to within about ${Math.round(position.coords.accuracy)} m. Open the link to check the pin.`,
        );
        setLocating(false);
      },
      (error) => {
        setStatus(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was refused. Allow it in the browser, or paste a Google Maps link."
            : "Could not get your location. Try again outside, or paste a Google Maps link.",
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  function clear() {
    setCoords(null);
    setUrl("");
    setStatus(null);
  }

  return (
    <div className="space-y-2 md:col-span-2">
      <InputField
        id="mapUrl"
        label="Google Maps location"
        type="url"
        inputMode="url"
        maxLength={MAP_URL_MAX}
        value={url}
        onChange={(event) => {
          setUrl(event.currentTarget.value);
          // A pasted link replaces the phone's location.
          setCoords(null);
        }}
        placeholder="https://maps.app.goo.gl/…"
        hint="Optional. In Google Maps, open the place, tap Share, copy the link and paste it here. Tenants see the exact pin only after you accept their request; before that they see the area."
        errors={errors}
      />
      <input type="hidden" name="latitude" value={coords?.lat ?? ""} />
      <input type="hidden" name="longitude" value={coords?.lng ?? ""} />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={useMyLocation}
          loading={locating}
        >
          <LocateFixed className="h-4 w-4" aria-hidden /> Use my current location
        </Button>
        {url ? (
          <>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
            >
              <MapPin className="h-4 w-4" aria-hidden /> Check on Google Maps
            </a>
            <Button type="button" variant="ghost" size="sm" onClick={clear}>
              <X className="h-4 w-4" aria-hidden /> Remove
            </Button>
          </>
        ) : null}
      </div>
      {status ? (
        <p className="text-muted text-xs" role="status">
          {status}
        </p>
      ) : null}
    </div>
  );
}
