#!/usr/bin/env bash
# Nightly database backup (.github/workflows/backup.yml). Usage: backup-db.sh <output file>
#
# 1. pg_dump of the shop's data, the customer logins (auth) and the migration ledger.
# 2. Restores it into an empty throw-away Postgres on this machine. Only a dump
#    that restores without one error goes on.
# 3. Encrypts it with BACKUP_PASSPHRASE (openssl, AES-256) and checks it opens again.
#
# The repository and its run logs are PUBLIC: never print rows, counts or the
# details of an error, never store the dump as a workflow artifact.
#
# Env: BACKUP_DB_PASSWORD (Supabase database password), BACKUP_PASSPHRASE.
set -euo pipefail
umask 077
out=${1:?output file}
PG=postgres:17   # same major version as the live database
HOST=aws-0-ap-southeast-2.pooler.supabase.com
DB_USER=postgres.khebwqdhucrdfpfadxry

work=$(mktemp -d)
trap 'docker rm -f backup-test >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
fail() { echo "::error::$1"; exit 1; }

[ "${#BACKUP_PASSPHRASE}" -ge 12 ] || fail "BACKUP_PASSPHRASE must be at least 12 characters"
docker pull -q "$PG" >/dev/null

# ---- 1. Dump (session pooler: GitHub has no IPv6) ----
PGPASSWORD="$BACKUP_DB_PASSWORD" docker run --rm -e PGPASSWORD -e PGSSLMODE=require -e PGCONNECT_TIMEOUT=30 "$PG" \
  pg_dump -h "$HOST" -p 5432 -U "$DB_USER" -d postgres -Fc -n public -n auth -n supabase_migrations \
  >"$work/shop.dump" 2>"$work/dump.log" || {
    if grep -qi "password authentication failed" "$work/dump.log"; then fail "The database password (BACKUP_DB_PASSWORD) is wrong"; fi
    fail "pg_dump failed: $(grep -oiE 'timeout|could not translate host|connection refused|permission denied|version mismatch|too many' "$work/dump.log" | sort -u | tr '\n' ' ')"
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
docker exec backup-test pg_restore --exit-on-error -L /tmp/list -U postgres -d postgres /tmp/shop.dump 2>"$work/restore.log" ||
  fail "The dump could not be restored, at: $(grep -oE 'TOC entry [0-9]+; [0-9]+ [0-9]+ [A-Z ]+ [a-z_0-9]+' "$work/restore.log" | head -3 | tr '\n' ',')"
[ "$(sql -c "SELECT (SELECT count(*) > 0 FROM products) AND (SELECT count(*) > 0 FROM auth.users) AND (SELECT count(*) > 0 FROM pos_sales)")" = t ] ||
  fail "The restored copy has no products, logins or sales"
echo "Restore test passed"

# ---- 3. Encrypt ----
openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -in "$work/shop.dump" -out "$out"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$out" | cmp -s - "$work/shop.dump" || fail "The encrypted file does not open"
echo "Encrypted"
