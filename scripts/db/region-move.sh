#!/usr/bin/env bash
# Backs up the old Supabase project's database and copies it into a new, empty project
# (docs/supabase-region-move.md). Run by the "Supabase region move" workflow; it can also run on
# a laptop with the same variables. It never writes to the old project.
#
#   OLD_DB_URL=postgresql://...  NEW_DB_URL=postgresql://...  scripts/db/region-move.sh <command>
#
#   check            reads both databases: versions, tables, users, migration history. No writes.
#   backup <dir>     pg_dump of the old project into <dir>: full.dump (custom format: schema and
#                    data of public, auth, storage and the migration history) and data.sql (the
#                    data-only dump that `copy` loads).
#   copy <dir>       backup into <dir>, apply the migrations to the new project (MIGRATE_CMD,
#                    default `supabase db push`), empty its tables and load every public and auth
#                    row in ONE transaction with triggers off, then `verify`.
#   verify           row count and checksum per table, sequence values and migration history,
#                    old against new. Exit 1 on any difference.
#
# The new project must have no accounts and no user rows (its migrations may already have run), or
# hold only an earlier copy: with REPLACE_NEW_DATA=yes `copy` replaces the data, but refuses when
# the new project has rows the old one lacks (an account or a row created after the switch),
# because those would be lost.
#
# Output is limited to table names and counts. Errors from psql and pg_dump are redacted before
# they are printed (full text stays in <dir>/logs), because a COPY error quotes the row, and the
# CI logs of a public repository are readable by anyone.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
: "${OLD_DB_URL:?OLD_DB_URL is required}"
: "${NEW_DB_URL:?NEW_DB_URL is required}"
SUMMARY_FILE="${SUMMARY_FILE:-/dev/null}"
LOG_DIR="${LOG_DIR:-$(mktemp -d)}"
mkdir -p "$LOG_DIR"
# Same text form for timestamps, dates and floats on both sides, so row checksums compare.
export PGTZ=UTC PGDATESTYLE=ISO,YMD PGCONNECT_TIMEOUT=20

# Tables loaded by `copy` and compared by `verify`: every table in public, and every auth table
# except the auth server's own migration bookkeeping.
TABLES_SQL="
  select n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition
     and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname <> 'schema_migrations'))
   order by 1"

# Prints only the ERROR lines of a log, with quoted values and key details masked.
redact() {
  grep -E '^(psql|pg_dump)?.*(ERROR|FATAL|error):' "$1" | head -20 |
    sed -E 's/"[^"]*"/"…"/g; s/\([^)]*\)=\([^)]*\)/(…)=(…)/g; s/(line [0-9]+):.*/\1/' >&2 || true
}

# Runs a command with stderr captured in $LOG_DIR/<name>.log; on failure prints the redacted errors.
quiet() {
  local name="$1"
  shift
  if ! "$@" 2>"$LOG_DIR/$name.log"; then
    echo "::error::$name failed:" >&2
    redact "$LOG_DIR/$name.log"
    return 1
  fi
}

q() { psql -X -q -v ON_ERROR_STOP=1 -At "$1" -c "$2"; }

side_facts() {
  local url="$1"
  q "$url" "select
      current_setting('server_version'),
      (select count(*) from pg_tables where schemaname = 'public'),
      (select count(*) from auth.users),
      coalesce((select count(*)::text from supabase_migrations.schema_migrations), 'none')" 2>/dev/null ||
    q "$url" "select current_setting('server_version'),
      (select count(*) from pg_tables where schemaname = 'public'),
      (select count(*) from auth.users), 'none'"
}

# Public tables, views and sequences the server-side key (service_role) cannot fully use.
# Supabase stopped granting new tables to the API roles automatically (changelog 45329): on a
# project created after that, a table that no migration grants to service_role is refused with
# 42501 even with the right secret key. Names only, no data.
SERVICE_ROLE_GAPS="select c.relname || ':' || case c.relkind when 'S' then 'sequence' else 'table' end
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S')
     and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
     and case when c.relkind = 'S'
              then not has_sequence_privilege('service_role', c.oid, 'usage, select')
              else not has_table_privilege('service_role', c.oid, 'select, insert, update, delete') end
   order by 1"

cmd_check() {
  local old new
  old="$(side_facts "$OLD_DB_URL")"
  new="$(side_facts "$NEW_DB_URL")"
  {
    echo "| | Postgres | public tables | auth users | migrations |"
    echo "|---|---|---|---|---|"
    echo "| old | ${old//|/ | } |"
    echo "| new | ${new//|/ | } |"
  } | tee -a "$SUMMARY_FILE"
  local side url gaps
  for side in old new; do
    url="OLD_DB_URL"; [[ $side == new ]] && url="NEW_DB_URL"
    gaps="$(q "${!url}" "$SERVICE_ROLE_GAPS")"
    echo "$side: service_role is missing privileges on $(grep -c . <<<"$gaps" || true) public objects ${gaps:+(${gaps//$'\n'/, })}" |
      tee -a "$SUMMARY_FILE"
  done
}

cmd_backup() {
  local dir="$1"
  mkdir -p "$dir"
  echo "▶ backup of the old project"
  quiet pg_dump_full pg_dump "$OLD_DB_URL" --format=custom --no-owner --no-privileges \
    --schema=public --schema=auth --schema=storage --schema=supabase_migrations \
    --file="$dir/full.dump"
  # Auth tables the new project lacks cannot be loaded; they stay in full.dump only.
  local exclude=() table
  while read -r table; do
    [[ -n "$table" ]] && exclude+=("--exclude-table=$table")
  done < <(comm -23 <(q "$OLD_DB_URL" "$TABLES_SQL") <(q "$NEW_DB_URL" "$TABLES_SQL") | grep '^auth\.' || true)
  if ((${#exclude[@]} > 0)); then
    echo "::warning::auth tables missing in the new project, kept in the backup only: ${exclude[*]#--exclude-table=}"
  fi
  quiet pg_dump_data pg_dump "$OLD_DB_URL" --data-only --no-owner --no-privileges \
    --schema=public --schema=auth --exclude-table=auth.schema_migrations "${exclude[@]}" \
    --file="$dir/data.sql"
  # pg_dump 17 writes `SET transaction_timeout`, which a Postgres older than 17 rejects.
  if (($(q "$NEW_DB_URL" "select current_setting('server_version_num')::int") < 170000)); then
    sed -i '/^SET transaction_timeout = /d' "$dir/data.sql"
  fi
  q "$OLD_DB_URL" "select current_setting('server_version')" >"$dir/old-server-version.txt"
  echo "  full.dump $(du -h "$dir/full.dump" | cut -f1), data.sql $(du -h "$dir/data.sql" | cut -f1)"
}

# public tables whose rows belong to a user: every table with a foreign key path to auth.users.
# Reference tables that migrations fill (cities, amenities, settings) are not among them.
USER_TABLES_SQL="
  with recursive linked(oid) as (
    select 'auth.users'::regclass::oid
    union
    select c.conrelid from pg_constraint c join linked l on c.confrelid = l.oid
     where c.contype = 'f')
  select n.nspname || '.' || r.relname
    from linked l join pg_class r on r.oid = l.oid join pg_namespace n on n.oid = r.relnamespace
   where n.nspname = 'public' and r.relkind in ('r', 'p')
   order by 1"

# Refuses to replace data in the new project that the old one does not have. A project with
# migrations but no accounts and no user rows (only reference data) counts as empty.
guard_new_project() {
  local users user_rows=0 table
  users="$(q "$NEW_DB_URL" "select count(*) from auth.users")"
  while read -r table; do
    [[ -n "$table" ]] && user_rows=$((user_rows + $(q "$NEW_DB_URL" "select count(*) from $table")))
  done < <(q "$NEW_DB_URL" "$USER_TABLES_SQL")
  if [[ "$users" == 0 && "$user_rows" == 0 ]]; then
    echo "  new project has no accounts and no user data (only what migrations create)"
    return 0
  fi
  if [[ "${REPLACE_NEW_DATA:-}" != "yes" ]]; then
    echo "::error::The new project already has $users accounts and $user_rows user rows. Rerun with replace_new_data only if they are an earlier copy from this workflow."
    return 1
  fi
  local only_new
  only_new="$(comm -13 <(q "$OLD_DB_URL" "select id from auth.users order by 1") \
    <(q "$NEW_DB_URL" "select id from auth.users order by 1") | wc -l)"
  if ((only_new > 0)); then
    echo "::error::$only_new accounts exist only in the new project (signed up after the switch?). Not replacing its data."
    return 1
  fi
  # A user table whose newest created_at is later in the new project got writes there.
  local newer=() with_created
  with_created="$(q "$OLD_DB_URL" "select table_schema || '.' || table_name from information_schema.columns
                                   where column_name = 'created_at' and table_schema = 'public' order by 1")"
  while read -r table; do
    [[ -z "$table" ]] && continue
    grep -qx "$table" <<<"$with_created" || continue
    local sql="select coalesce(extract(epoch from max(created_at)), 0) from $table"
    if awk -v a="$(q "$NEW_DB_URL" "$sql")" -v b="$(q "$OLD_DB_URL" "$sql")" 'BEGIN { exit !(a > b) }'; then
      newer+=("$table")
    fi
  done < <(q "$NEW_DB_URL" "$USER_TABLES_SQL")
  if ((${#newer[@]} > 0)); then
    echo "::error::The new project has rows newer than the old one in: ${newer[*]}. Not replacing its data."
    return 1
  fi
  echo "  new project holds only an earlier copy; replacing it"
}

cmd_copy() {
  local dir="$1"
  echo "▶ checks on the new project"
  guard_new_project
  cmd_backup "$dir"

  echo "▶ migrations on the new project"
  if [[ -n "${MIGRATE_CMD:-}" ]]; then
    quiet migrate bash -c "$MIGRATE_CMD"
  else
    quiet migrate supabase db push --db-url "$NEW_DB_URL"
  fi

  # The tables the new project has after its migrations; a public table the old project has but
  # the new one lacks means the two are on different migrations, so stop before loading.
  local missing
  missing="$(comm -23 <(q "$OLD_DB_URL" "$TABLES_SQL" | grep '^public\.') \
    <(q "$NEW_DB_URL" "$TABLES_SQL" | grep '^public\.') || true)"
  if [[ -n "$missing" ]]; then
    echo "::error::public tables missing in the new project after migrations: $(echo "$missing" | tr '\n' ' ')"
    return 1
  fi

  echo "▶ load the data (one transaction)"
  # Everything the dump will load is emptied first: the migrations inserted reference rows
  # (cities, amenities, settings) that the dump holds too. public tables are truncated (postgres
  # owns them; no CASCADE, so a foreign key from outside the list stops the load instead of
  # emptying another table). auth tables belong to the auth server, so they are emptied with
  # DELETE after triggers are switched off; no RESTART IDENTITY either, the dump sets every
  # sequence.
  local loaded
  loaded="$(comm -12 <(q "$OLD_DB_URL" "$TABLES_SQL") <(q "$NEW_DB_URL" "$TABLES_SQL"))"
  {
    echo "truncate table $(grep '^public\.' <<<"$loaded" | paste -sd, -);"
    echo "set session_replication_role = replica;"
    grep '^auth\.' <<<"$loaded" | sed 's/.*/delete from &;/'
  } >"$dir/load-pre.sql"
  printf 'set session_replication_role = origin;\n' >"$dir/load-post.sql"
  quiet load psql -X -q -v ON_ERROR_STOP=1 --single-transaction "$NEW_DB_URL" \
    -f "$dir/load-pre.sql" -f "$dir/data.sql" -f "$dir/load-post.sql" -o /dev/null
  quiet analyze psql -X -q -v ON_ERROR_STOP=1 "$NEW_DB_URL" -c "analyze;"
  echo "  loaded"
  cmd_verify
}

# One line per table: "<table>|<rows>|<md5>", over the columns both projects have.
table_checksums() {
  local url="$1" columns_file="$2" sql=""
  local table cols
  while IFS='|' read -r table cols; do
    sql+="select '$table' || '|' || count(*) || '|' || coalesce(md5(string_agg(h, '' order by h)), '')
            from (select md5(row($cols)::text) h from $table) s
          union all "
  done <"$columns_file"
  q "$url" "${sql% union all }"
}

columns_of() {
  q "$1" "select table_schema || '.' || table_name || '|' || quote_ident(column_name)
            from information_schema.columns
           where table_schema || '.' || table_name in (select x from ($TABLES_SQL) t(x))
           order by 1"
}

cmd_verify() {
  echo "▶ verify old against new"
  local work
  work="$(mktemp -d)"
  q "$OLD_DB_URL" "$TABLES_SQL" >"$work/old-tables"
  q "$NEW_DB_URL" "$TABLES_SQL" >"$work/new-tables"
  columns_of "$OLD_DB_URL" >"$work/old-cols"
  columns_of "$NEW_DB_URL" >"$work/new-cols"
  comm -12 "$work/old-cols" "$work/new-cols" |
    awk -F'|' '{ cols[$1] = cols[$1] ? cols[$1] "," $2 : $2 } END { for (t in cols) print t "|" cols[t] }' |
    sort >"$work/common"
  table_checksums "$OLD_DB_URL" "$work/common" | sort >"$work/old-sums"
  table_checksums "$NEW_DB_URL" "$work/common" | sort >"$work/new-sums"

  local bad=0 table old_rows old_sum new_rows new_sum status
  {
    echo "| table | old rows | new rows | checksum |"
    echo "|---|---|---|---|"
  } >>"$SUMMARY_FILE"
  while IFS='|' read -r table old_rows old_sum; do
    IFS='|' read -r _ new_rows new_sum < <(awk -F'|' -v t="$table" '$1 == t' "$work/new-sums" | grep . || echo "$table|missing|")
    if [[ "$old_rows" == "$new_rows" && "$old_sum" == "$new_sum" ]]; then status="same"; else status="DIFFERENT"; bad=1; fi
    printf '%-40s %8s %8s  %s\n' "$table" "$old_rows" "$new_rows" "$status"
    echo "| $table | $old_rows | $new_rows | $status |" >>"$SUMMARY_FILE"
  done <"$work/old-sums"
  for table in $(comm -23 "$work/old-tables" "$work/new-tables"); do
    echo "$table: only in the old project"
    echo "| $table | | missing | DIFFERENT |" >>"$SUMMARY_FILE"
    bad=1
  done
  local only_old_cols
  only_old_cols="$(comm -23 "$work/old-cols" "$work/new-cols" | grep '^public\.' || true)"
  if [[ -n "$only_old_cols" ]]; then
    echo "public columns only in the old project: $(echo "$only_old_cols" | tr '\n' ' ')"
    bad=1
  fi
  local auth_cols
  auth_cols="$(comm -23 "$work/old-cols" "$work/new-cols" | grep -c '^auth\.' || true)"
  ((auth_cols > 0)) && echo "note: $auth_cols auth columns exist only in the old project (newer auth server); not compared"

  local sequences="select schemaname || '.' || sequencename || '|' || coalesce(last_value, 0)
                     from pg_sequences where schemaname = 'public' order by 1"
  if ! diff <(q "$OLD_DB_URL" "$sequences") <(q "$NEW_DB_URL" "$sequences") >/dev/null; then
    echo "sequences: DIFFERENT"
    bad=1
  else
    echo "sequences: same"
  fi
  local history="select version from supabase_migrations.schema_migrations order by 1"
  if ! diff <(q "$OLD_DB_URL" "$history") <(q "$NEW_DB_URL" "$history") >/dev/null; then
    echo "migration history: DIFFERENT"
    bad=1
  else
    echo "migration history: same ($(q "$NEW_DB_URL" "select count(*) from supabase_migrations.schema_migrations") migrations)"
  fi
  rm -rf "$work"
  if ((bad)); then
    echo "::error::the new project differs from the old one"
    return 1
  fi
  echo "  every table matches"
}

case "${1:-}" in
  check) cmd_check ;;
  backup) cmd_backup "${2:?backup needs a directory}" ;;
  copy) cmd_copy "${2:?copy needs a directory}" ;;
  verify) cmd_verify ;;
  *)
    sed -n '2,25p' "$0"
    exit 2
    ;;
esac
