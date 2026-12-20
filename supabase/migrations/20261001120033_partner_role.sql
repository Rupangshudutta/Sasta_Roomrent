-- 0033: the Listing Partner role (issue #42).
--
-- Partners visit room owners, get them to join Sasta Room and earn for each owner whose first
-- listing is approved. "tenant" keeps meaning the room seeker everywhere in the app.
--
-- Why a file of its own: Postgres refuses to use an enum value in the transaction that adds
-- it ("unsafe use of new value"), and each migration file runs in one transaction. Everything
-- that uses 'partner' is in 0034.

alter type public.user_role add value if not exists 'partner';
