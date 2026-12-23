#!/usr/bin/env bash
# Opens a downloaded backup: bash scripts/open-backup.sh 2026-12-25_0217.dump.enc
# Asks for the backup passphrase and writes the .dump beside it. How to put the
# data back: docs/backup.md.
set -euo pipefail
umask 077
in=${1:?backup file (.dump.enc)}
out=${in%.enc}
[ "$out" != "$in" ] || { echo "The file name must end in .enc"; exit 1; }
[ ! -e "$out" ] || { echo "$out is already there"; exit 1; }
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in "$in" -out "$out" || { rm -f "$out"; echo "Wrong passphrase or damaged file"; exit 1; }
[ "$(head -c 5 "$out")" = PGDMP ] || { rm -f "$out"; echo "Wrong passphrase or damaged file"; exit 1; }
echo "Opened: $out"
