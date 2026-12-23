# Database backup

`.github/workflows/backup.yml` runs every night at 02:17 (Dhaka) and from Admin → Backup → "Back up now".
`scripts/backup-db.sh` dumps the schemas `public`, `auth` (customer logins) and `supabase_migrations`, restores the
dump into an empty Postgres 17 on the runner, and only then encrypts it (AES-256, `BACKUP_PASSPHRASE`) and stores it in
the private R2 bucket `artssports-backups`: `daily/` (30 days), `monthly/` (last of each month, kept).

Not in it: picture files (R2 bucket `arts`), Supabase Storage files, env values and secrets.
The repo and its run logs are public: never print data there or store the dump as an artifact.

## One-time setup

1. Bucket (private) and the 30-day rule:

   ```bash
   npx wrangler r2 bucket create artssports-backups
   npx wrangler r2 bucket lifecycle add artssports-backups daily-30-days daily/ --expire-days 30
   ```

2. GitHub → repo Settings → Environments → `production` → Add secret (the owner does this):
   - `BACKUP_DB_PASSWORD`: the Supabase database password. Forgotten? Supabase → Project Settings → Database →
     Reset database password. The website does not use it.
   - `BACKUP_PASSPHRASE`: a new password of at least 12 characters. Keep it on paper or in a password manager as well.
     **Without it no backup can be opened.** After a change, older files still need the old one.

GitHub stops scheduled runs of a public repo after 60 days without a commit. The admin dashboard shows a red line
when the last backup is older than 36 hours.

## Getting data back

Never restore over the live database: it would wipe newer sales. Restore beside it, then copy what is missing.

1. Admin → Backup → Download, then open it (asks for the passphrase):

   ```bash
   bash scripts/open-backup.sh ~/Downloads/arts-sports-2026-12-25_0217.dump.enc
   ```

2. Start an empty Postgres 17 and prepare it with the roles, schemas and extensions listed in step 2 of
   `scripts/backup-db.sh`; then `pg_restore` with the same list filter. The nightly run does exactly this.
3. Some rows lost (a deleted product, a sale): read them from the copy and insert them in the live database.
4. The whole project lost: new Supabase project → `pg_restore --no-owner -n public` and
   `--data-only -n auth -t users -t identities`, then the new URL and keys in `APP_ENV`. Not tried yet.
