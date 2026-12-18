import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";

import { Alert } from "@/components/ui/alert";
import { listingStatusMeta } from "@/features/listings/components/listing-status-badge";
import { propertyPhotoUrl } from "@/lib/supabase/storage";

import type { ListingPhotoMatch } from "../queries";

type PhotoMatchesProps = {
  /** This listing's photos in display order, so a match can say "photo 2". */
  photos: readonly { id: string }[];
  matches: readonly ListingPhotoMatch[];
};

/**
 * Moderation hint on the admin review page: photos of this listing that also
 * appear in other listings (perceptual hash match, migration 0027). Another
 * owner's copy is the classic fake-listing signal; the same owner reusing a
 * photo across rooms in one building is usually fine, so it is listed quietly.
 */
export function PhotoMatches({ photos, matches }: PhotoMatchesProps) {
  if (matches.length === 0) return null;
  const position = new Map(photos.map((photo, index) => [photo.id, index + 1]));
  const otherOwners = matches.filter((m) => !m.same_owner);
  const sameOwner = matches.filter((m) => m.same_owner);

  return (
    <div className="space-y-3">
      {otherOwners.length > 0 ? (
        <Alert tone="error" title="Photos also used by another owner">
          <MatchList matches={otherOwners} position={position} />
        </Alert>
      ) : null}
      {sameOwner.length > 0 ? (
        <Alert tone="info" title="Photos this owner also uses in other listings">
          <MatchList matches={sameOwner} position={position} />
        </Alert>
      ) : null}
    </div>
  );
}

function MatchList({
  matches,
  position,
}: {
  matches: readonly ListingPhotoMatch[];
  position: ReadonlyMap<string, number>;
}) {
  return (
    <ul className="mt-2 space-y-2">
      {matches.map((match) => (
        <li key={`${match.photo_id}-${match.match_photo_id}`} className="flex items-center gap-3">
          <span className="rounded-card-sm bg-surface relative h-12 w-16 shrink-0 overflow-hidden">
            <Image
              src={propertyPhotoUrl(match.match_storage_path)}
              alt=""
              fill
              sizes="64px"
              className="object-cover"
            />
          </span>
          <span className="text-sm">
            Photo {position.get(match.photo_id) ?? "?"}{" "}
            {match.distance === 0 ? "is identical to" : "looks the same as"} a photo in{" "}
            <Link
              href={`/admin/listings/${match.match_property_id}` as Route}
              className="font-medium underline"
            >
              {match.match_property_title}
            </Link>{" "}
            ({listingStatusMeta[match.match_property_status].label}).
          </span>
        </li>
      ))}
    </ul>
  );
}
