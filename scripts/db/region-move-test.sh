#!/usr/bin/env bash
# Tests scripts/db/region-move.sh on plain Postgres: builds an "old" database with every migration
# and some accounts and rows, an empty "new" one, copies old into new and checks that verify
# passes, that it catches a difference, and that a second copy refuses to drop rows made only in
# the new project.
#
# Usage: DATABASE_URL=postgres://... scripts/db/region-move-test.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ADMIN_URL="${DATABASE_URL:-postgresql://postgres@localhost:5432/postgres}"
OLD_URL="${ADMIN_URL%/*}/sasta_move_old"
NEW_URL="${ADMIN_URL%/*}/sasta_move_new"
PSQL=(psql -v ON_ERROR_STOP=1 -X -q -t -o /dev/null)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# What a fresh Supabase project already has before our migrations: the shim, a few more auth
# tables (one with a foreign key, one with a sequence) and the CLI's migration history table.
base() {
  "${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists $1 with (force);"
  "${PSQL[@]}" "$ADMIN_URL" -c "create database $1;"
  local url="${ADMIN_URL%/*}/$1"
  "${PSQL[@]}" "$url" -f "$ROOT/scripts/db/supabase-shim.sql"
  "${PSQL[@]}" "$url" <<'SQL'
create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null, identity_data jsonb not null default '{}');
create table auth.refresh_tokens (id bigserial primary key, user_id text, token text);
create table auth.schema_migrations (version text primary key);
insert into auth.schema_migrations values ('20240101');
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key, name text, statements text[]);
SQL
}

# Applies the migrations not yet recorded, as `supabase db push` does.
migrate() {
  local url="$1" file name
  for file in "$ROOT"/supabase/migrations/*.sql; do
    name="$(basename "$file" .sql)"
    [[ -n "$(psql -X -At "$url" -c "select 1 from supabase_migrations.schema_migrations
                                     where version = '${name%%_*}'")" ]] && continue
    "${PSQL[@]}" --single-transaction "$url" -f "$file"
    "${PSQL[@]}" "$url" -c "insert into supabase_migrations.schema_migrations (version, name)
                            values ('${name%%_*}', '${name#*_}')"
  done
}

# Called back by region-move.sh as its MIGRATE_CMD (stands in for `supabase db push`).
if [[ "${1:-}" == "--migrate-only" ]]; then
  migrate "$2"
  exit 0
fi

echo "▶ old project: migrations, seed, accounts and rows"
base sasta_move_old
migrate "$OLD_URL"
"${PSQL[@]}" "$OLD_URL" -f "$ROOT/supabase/seed.sql"
"${PSQL[@]}" "$OLD_URL" <<'SQL'
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000001', 'move-tenant@test.local', '$2a$10$hash1',
   '{"first_name":"Move","last_name":"Tenant","phone":"9000000801"}'),
  ('00000000-0000-0000-0000-000000000002', 'move-owner@test.local', '$2a$10$hash2',
   '{"role":"owner","first_name":"Move","last_name":"Owner","phone":"9000000802"}'),
  ('00000000-0000-0000-0000-000000000003', 'move-admin@test.local', '$2a$10$hash3',
   '{"first_name":"Move","last_name":"Admin","phone":"9000000803"}');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-000000000003';
insert into auth.identities (user_id, provider)
  select id, 'email' from auth.users where email like 'move-%';
insert into auth.refresh_tokens (user_id, token) values ('x', 'a'), ('y', 'b');
-- An identity column (generated always): COPY keeps the ids, the dump moves the sequence on.
insert into public.contact_messages (name, email, message) values
  ('Old Visitor', 'visitor@test.local', 'Is the room near the station?'),
  ('Other Visitor', 'other@test.local', 'Is there a mess nearby?');
delete from public.contact_messages where name = 'Old Visitor';
SQL

echo "▶ new project: migrations already applied, no accounts (as Mumbai was)"
base sasta_move_new
migrate "$NEW_URL"
export OLD_DB_URL="$OLD_URL" NEW_DB_URL="$NEW_URL" LOG_DIR="$WORK/logs"
export MIGRATE_CMD="bash '$ROOT/scripts/db/region-move-test.sh' --migrate-only '$NEW_URL'"

echo "▶ copy"
bash "$ROOT/scripts/db/region-move.sh" copy "$WORK/backup" | tee "$WORK/copy.out"
grep -q "every table matches" "$WORK/copy.out"
test -s "$WORK/backup/full.dump"
pg_restore --list "$WORK/backup/full.dump" | grep "TABLE DATA auth users" >/dev/null ||
  { echo "full.dump lacks auth.users"; exit 1; }

check() { [[ "$(psql -X -At "$NEW_URL" -c "$1")" == "$2" ]] || { echo "FAIL: $1 (want $2)"; exit 1; }; }
check "select count(*) from auth.users" 3
check "select count(*) from public.profiles" 3
check "select role from public.profiles where id = '00000000-0000-0000-0000-000000000003'" admin
check "select encrypted_password from auth.users where email = 'move-owner@test.local'" '$2a$10$hash2'
check "select count(*) from auth.identities" 3
check "select count(*) from public.cities" "$(psql -X -At "$OLD_URL" -c "select count(*) from public.cities")"
# The sequence continues after the copied rows (the dump sets it).
check "select nextval('auth.refresh_tokens_id_seq')" 3
check "select id from public.contact_messages" 2

echo "▶ verify catches a later write to the old project"
"${PSQL[@]}" "$OLD_URL" -c "update public.profiles set first_name = 'Changed'
                             where id = '00000000-0000-0000-0000-000000000001'"
if bash "$ROOT/scripts/db/region-move.sh" verify >"$WORK/verify.out"; then
  echo "FAIL: verify passed after a change"; exit 1
fi
grep -q "public.profiles .* DIFFERENT" "$WORK/verify.out"

echo "▶ a second copy needs REPLACE_NEW_DATA=yes"
if bash "$ROOT/scripts/db/region-move.sh" copy "$WORK/backup2" >"$WORK/copy2.out" 2>&1; then
  echo "FAIL: copy over data ran without REPLACE_NEW_DATA"; exit 1
fi
REPLACE_NEW_DATA=yes bash "$ROOT/scripts/db/region-move.sh" copy "$WORK/backup3" >"$WORK/copy3.out"
grep -q "every table matches" "$WORK/copy3.out"
check "select first_name from public.profiles where id = '00000000-0000-0000-0000-000000000001'" Changed

echo "▶ it refuses when the new project has an account the old one lacks"
"${PSQL[@]}" "$NEW_URL" -c "insert into auth.users (email, raw_user_meta_data)
                             values ('after-switch@test.local', '{\"first_name\":\"New\"}')"
if REPLACE_NEW_DATA=yes bash "$ROOT/scripts/db/region-move.sh" copy "$WORK/backup4" >"$WORK/copy4.out" 2>&1; then
  echo "FAIL: copy replaced data that exists only in the new project"; exit 1
fi
grep -q "accounts exist only in the new project" "$WORK/copy4.out"
check "select count(*) from auth.users where email = 'after-switch@test.local'" 1

echo "▶ it refuses when the new project has newer rows than the old one"
"${PSQL[@]}" "$NEW_URL" -c "delete from auth.users where email = 'after-switch@test.local'"
"${PSQL[@]}" "$NEW_URL" -c "insert into public.contact_messages (name, email, message)
                             values ('After Switch', 'late@test.local', 'Sent after the switch')"
if REPLACE_NEW_DATA=yes bash "$ROOT/scripts/db/region-move.sh" copy "$WORK/backup5" >"$WORK/copy5.out" 2>&1; then
  echo "FAIL: copy replaced rows that exist only in the new project"; exit 1
fi
grep -q "newer than the old one in: public.contact_messages" "$WORK/copy5.out"

echo "✓ region move test passed"
