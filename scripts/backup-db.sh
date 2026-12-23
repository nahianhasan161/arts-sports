#!/usr/bin/env bash
# Nightly database backup (.github/workflows/backup.yml). Usage: backup-db.sh <output file>
#
# 1. pg_dump of the shop's data, the customer logins (auth) and the migration ledger.
# 2. Restores it into an empty throw-away Postgres on this machine. Only a dump
#    whose tables and rows all go in goes on.
# 3. Copies it to the output file; with BACKUP_PASSPHRASE set, encrypted
#    (openssl, AES-256) and checked that it opens again.
#
# The repository and its run logs are PUBLIC: never print rows, counts or the
# details of an error, never store the dump as a workflow artifact.
#
# Env: SUPABASE_ACCESS_TOKEN. No database password: Supabase gives a read-only
# login that ends by itself after some minutes. BACKUP_PASSPHRASE is optional.
set -euo pipefail
umask 077
out=${1:?output file}
PG=postgres:17   # same major version as the live database
HOST=aws-0-ap-southeast-2.pooler.supabase.com
REF=khebwqdhucrdfpfadxry

work=$(mktemp -d)
trap 'docker rm -f backup-test >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
fail() { echo "::error::$1"; exit 1; }
# Postgres' own error lines without anything that could be data: quoted text,
# brackets and long numbers go, DETAIL / COPY lines are never printed.
safe() { grep -E '^(pg_restore|psql|ERROR|Error)' "$1" | sed -E 's/"[^"]*"/".."/g; s/\([^)]*\)/(..)/g; s/[0-9]{5,}/N/g' | cut -c1-200 | head -6 | tr '\n' '|' || true; }

pass=${BACKUP_PASSPHRASE:-}
[ -z "$pass" ] || [ "${#pass}" -ge 12 ] || fail "BACKUP_PASSPHRASE must be at least 12 characters"
docker pull -q "$PG" >/dev/null

# ---- 1. Dump (session pooler: GitHub has no IPv6) ----
code=$(curl -sS -o "$work/login.json" -w '%{http_code}' -X POST "https://api.supabase.com/v1/projects/$REF/cli/login-role" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H 'Content-Type: application/json' -d '{"read_only":true}') || code=000
[ "$code" = 201 ] || [ "$code" = 200 ] || fail "Supabase gave no database login (HTTP $code). Is SUPABASE_ACCESS_TOKEN in APP_ENV still valid?"
role=$(jq -r .role "$work/login.json")
PGPASSWORD=$(jq -r .password "$work/login.json"); export PGPASSWORD
echo "::add-mask::$PGPASSWORD"
dump() {
  docker run --rm -e PGPASSWORD -e PGSSLMODE=require -e PGCONNECT_TIMEOUT=30 "$PG" \
    pg_dump -h "$HOST" -p 5432 -U "$role.$REF" -d postgres --role=supabase_read_only_user -Fc -n public -n auth -n supabase_migrations \
    >"$work/shop.dump" 2>"$work/dump.log"
}
# The pooler can need some seconds to know a new login.
dump || { sleep 15; dump; } || { sleep 30; dump; } || {
    fail "pg_dump failed: $(grep -oiE 'timeout|password authentication failed|tenant or user not found|could not translate host|connection refused|permission denied|version mismatch|too many' "$work/dump.log" | sort -u | tr '\n' ' ')"
  }
echo "Dump made"

# ---- 2. Restore test ----
docker run -d --name backup-test --network none -e POSTGRES_PASSWORD=test "$PG" >/dev/null
for _ in $(seq 60); do docker exec backup-test pg_isready -q -h 127.0.0.1 && break; sleep 1; done
sql() { docker exec -i backup-test psql -qAt -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
# What a Supabase project already has and a dump of these schemas does not carry.
sql >/dev/null <<'SQL'
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','dashboard_user','supabase_admin',
    'supabase_auth_admin','supabase_storage_admin','supabase_replication_admin','supabase_realtime_admin',
    'supabase_read_only_user','supabase_etl_admin','supabase_privileged_role','cli_login_postgres','pgbouncer']
  LOOP EXECUTE format('CREATE ROLE %I', r); END LOOP; END $$;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" SCHEMA extensions;
CREATE EXTENSION btree_gist SCHEMA public;
CREATE EXTENSION pg_trgm SCHEMA public;
SQL
docker exec -i backup-test sh -c 'cat >/tmp/shop.dump' <"$work/shop.dump"
docker exec backup-test sh -c "pg_restore -l /tmp/shop.dump | grep -v ' SCHEMA - public ' >/tmp/list"
restore() { docker exec backup-test pg_restore "$@" -L /tmp/list -U postgres -d postgres /tmp/shop.dump 2>"$work/restore.log"; }
restore --exit-on-error --section=pre-data --section=data || fail "The dump could not be restored: $(safe "$work/restore.log")"
# Indexes, links and triggers. A link the live rows themselves break (a profile
# whose login is gone) is no fault of the dump: named as a warning, all else fails.
if ! restore --section=post-data; then
  errors=$(grep -c '^pg_restore: error:' "$work/restore.log" || true)
  links=$(grep -cE '^pg_restore: error: .*violates foreign key constraint' "$work/restore.log" || true)
  [ "$errors" -gt 0 ] && [ "$errors" = "$links" ] || fail "The dump could not be restored: $(grep -v 'violates foreign key' "$work/restore.log" >"$work/other.log"; safe "$work/other.log")"
  echo "::warning::Rows in the live database point to rows that are gone: $(grep -oE 'violates foreign key constraint "[a-z0-9_]+"' "$work/restore.log" | cut -d'"' -f2 | sort -u | tr '\n' ' ')"
fi
[ "$(sql -c "SELECT (SELECT count(*) > 0 FROM products) AND (SELECT count(*) > 0 FROM auth.users) AND (SELECT count(*) > 0 FROM pos_sales)")" = t ] ||
  fail "The restored copy has no products, logins or sales"
echo "Restore test passed"

# ---- 3. Output ----
if [ -z "$pass" ]; then
  cp "$work/shop.dump" "$out"
  echo "Ready, not encrypted"
  exit 0
fi
openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -in "$work/shop.dump" -out "$out"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$out" | cmp -s - "$work/shop.dump" || fail "The encrypted file does not open"
echo "Encrypted"
