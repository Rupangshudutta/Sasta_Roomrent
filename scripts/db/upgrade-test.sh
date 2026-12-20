#!/usr/bin/env bash
# Applies every migration except the newest, adds accounts the way live data already has them,
# then applies the newest migration in ONE transaction, as `supabase db push` does on production.
#
# Why: test.sh runs all migrations on an empty database and creates users afterwards, so a
# migration that breaks on rows that already exist (a backfill a new trigger refuses, a new
# constraint old rows violate) passes there and fails only on the live database. 0034 had
# exactly that bug before it shipped.
#
# Usage: DATABASE_URL=postgres://... scripts/db/upgrade-test.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DB_NAME="${UPGRADE_DB_NAME:-sasta_room_upgrade}"
ADMIN_URL="${DATABASE_URL:-postgresql://postgres@localhost:5432/postgres}"
TEST_URL="${ADMIN_URL%/*}/${DB_NAME}"
PSQL=(psql -v ON_ERROR_STOP=1 -X -q -t -o /dev/null)

mapfile -t files < <(ls "$ROOT"/supabase/migrations/*.sql | sort)
newest="${files[-1]}"

"${PSQL[@]}" "$ADMIN_URL" -c "drop database if exists ${DB_NAME} with (force);" >/dev/null
"${PSQL[@]}" "$ADMIN_URL" -c "create database ${DB_NAME};" >/dev/null
"${PSQL[@]}" "$TEST_URL" -f "$ROOT/scripts/db/supabase-shim.sql"
for file in "${files[@]}"; do
  [[ "$file" == "$newest" ]] && continue
  "${PSQL[@]}" --single-transaction "$TEST_URL" -f "$file"
done
"${PSQL[@]}" "$TEST_URL" -f "$ROOT/supabase/seed.sql"

# Existing accounts of every kind, one of them already deleted (0028 tombstone).
"${PSQL[@]}" "$TEST_URL" <<'SQL'
insert into auth.users (id, email, raw_user_meta_data) values
  (gen_random_uuid(), 'upgrade-tenant@test.local', '{"first_name":"Old","last_name":"Tenant","phone":"9000000901"}'),
  (gen_random_uuid(), 'upgrade-owner@test.local', '{"role":"owner","first_name":"Old","last_name":"Owner","phone":"9000000902"}'),
  (gen_random_uuid(), 'upgrade-gone@test.local', '{"first_name":"Gone"}');
update public.profiles set deleted_at = now(), email = null, is_active = false
 where email = 'upgrade-gone@test.local';
-- Referral rewards as 0034 left them: one approved and waiting for a payout, one already paid.
insert into auth.users (id, email, raw_user_meta_data) values
  (gen_random_uuid(), 'upgrade-owner2@test.local', '{"role":"owner","first_name":"Second","phone":"9000000903"}');
insert into public.referral_rewards (referrer_id, referred_owner_id, owner_label, source, amount, status)
select t.id, o.id, 'Old O.', 'code', 50, 'approved'
  from public.profiles t, public.profiles o
 where t.email = 'upgrade-tenant@test.local' and o.email = 'upgrade-owner@test.local';
insert into public.referral_payouts (recipient_id, amount, reward_count, method, destination, reference)
select id, 50, 1, 'upi', 'UPI old@okaxis', 'UTR-OLD-1' from public.profiles where email = 'upgrade-tenant@test.local';
insert into public.referral_rewards (referrer_id, referred_owner_id, owner_label, source, amount, status, payout_id)
select t.id, o.id, 'Second', 'code', 50, 'paid', (select id from public.referral_payouts limit 1)
  from public.profiles t, public.profiles o
 where t.email = 'upgrade-tenant@test.local' and o.email = 'upgrade-owner2@test.local';
SQL

echo "▶ upgrade to $(basename "$newest") over existing data"
"${PSQL[@]}" --single-transaction "$TEST_URL" -f "$newest"

# Optional checks for what this migration did to that data: supabase/tests/upgrade/<migration>.sql
checks="$ROOT/supabase/tests/upgrade/$(basename "$newest")"
if [[ -f "$checks" ]]; then
  echo "▶ checks $(basename "$checks")"
  "${PSQL[@]}" "$TEST_URL" -f "$checks"
fi
echo "✓ newest migration applies over existing data"
