-- 0032: drop property_photos_phash_idx (Supabase Advisor "Unused Index", issue #40).
--
-- Why: no query looks a photo up by its fingerprint alone.
--   - Rule 1 (same photo twice in one listing, trigger property_photos_reject_near_duplicate)
--     filters on property_id and is served by property_photos_property_phash_idx
--     (property_id, phash), which also enforces the exact-match backstop. Kept.
--   - Rule 2 (admin: same photo in other listings, listing_photo_matches) compares hamming
--     distance with private.phash_distance(), which a btree cannot serve; it is a full pass.
-- With 50,000 synthetic photos neither query picks this index, so it only costs write time
-- and space on every photo upload. The other 16 "unused" indexes are kept on purpose (foreign
-- keys, search, date-ordered lists); see issue #40.
--
-- Safe on live: a plain DROP INDEX takes a short exclusive lock on property_photos, which is
-- small. No data changes, no app change needed.
--
-- To reverse, apply in a new migration:
--   create index property_photos_phash_idx
--     on public.property_photos (phash) where phash is not null;

drop index if exists public.property_photos_phash_idx;
