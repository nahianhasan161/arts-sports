# Arts Sports on Cloudflare (Workers + R2)

The storefront runs on **Cloudflare Workers** (built with
[OpenNext](https://opennext.js.org/cloudflare)). Supabase is still the
database and auth provider.

**Images: Tigris now, R2 later.** The app picks the storage provider from the
environment: it uses R2 once `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and
`R2_SECRET_ACCESS_KEY` are all set, and the existing Tigris bucket
(`TIGRIS_STORAGE_*`) until then. No code change is needed to switch.

## Deploy now (with Tigris images)

1. `npx wrangler login` (once per computer).
2. Set the Worker's Tigris secrets:

   ```bash
   npx wrangler secret put TIGRIS_STORAGE_ENDPOINT
   npx wrangler secret put TIGRIS_STORAGE_ACCESS_KEY_ID
   npx wrangler secret put TIGRIS_STORAGE_SECRET_ACCESS_KEY
   npx wrangler secret put TIGRIS_STORAGE_BUCKET
   ```

3. Put the production site URL in `.env.production.local` (git-ignored; it
   overrides `.env.local` for production builds only), then `npm run deploy`:

   ```env
   NEXT_PUBLIC_SITE_URL=https://arts-sports.arts-sports.workers.dev
   ```
4. Add that URL to **Supabase → Authentication → URL Configuration** redirect
   URLs so Google sign-in works.

Images keep streaming through `/api/media` from Tigris, exactly as before.

## Later: moving images to R2

The steps below are for when R2 is enabled on the Cloudflare account.

Live now at **https://arts-sports.arts-sports.workers.dev** (account
artssportsbd@gmail.com). Until the domain is added, the site uses free
Cloudflare addresses:

| What | Before launch | After launch |
| --- | --- | --- |
| Website | `https://arts-sports.<subdomain>.workers.dev` | `https://artssports.com` |
| Images | `https://pub-<hash>.r2.dev` | `https://media.artssports.com` |

Switching to the domain later is only an env change plus one script (step 8).

---

## R2 setup

### 1. Cloudflare account and R2

1. Sign in at <https://dash.cloudflare.com> (create an account if needed).
2. Open **R2 Object Storage** and enable it. Cloudflare asks for a payment
   method; the free tier (10 GB storage, no egress fees) covers this shop.

### 2. Log wrangler in (once per computer)

```bash
npx wrangler login
```

This opens your browser to approve access.

### 3. Create the bucket

```bash
npx wrangler r2 bucket create artssports-media
```

### 4. Create an R2 API token

Dashboard → R2 → **Manage API tokens** → **Create API token**:

- Permission: **Object Read & Write**
- Bucket: `artssports-media`

Copy the **Access Key ID**, **Secret Access Key**, and your **Account ID**
(shown on the R2 overview page) into `.env`:

```env
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET=artssports-media
```

### 5. Turn on the free public URL

Dashboard → R2 → `artssports-media` → **Settings** → **Public Development URL**
→ **Enable**. Put the `https://pub-....r2.dev` address in `.env`:

```env
R2_PUBLIC_URL=https://pub-xxxxxxxx.r2.dev
```

(r2.dev is rate-limited and meant for pre-launch. Use a custom domain for
production. See step 8.)

Check everything:

```bash
node scripts/r2-setup.mjs --delete
```

### 6. Copy the existing images from Tigris

The old Tigris keys are still in `.env`, so:

```bash
node scripts/r2-migrate-from-tigris.mjs
node scripts/r2-migrate-from-tigris.mjs --run
```

The second command copies and then verifies every image the database
references. It must end with **"All media is in R2"**. Re-running it is safe.

Then point the database at R2:

```bash
node scripts/r2-set-media-prefix.mjs
```

Images uploaded earlier for the landing page keep their `/api/media/...` links,
which the app still serves from R2.

### 7. Deploy

Set the Worker's secrets (once, and again whenever one changes):

```bash
npx wrangler secret put R2_ACCOUNT_ID
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY
npx wrangler secret put R2_PUBLIC_URL
```

Make sure `NEXT_PUBLIC_SITE_URL` in `.env.production.local` is the live
address (it is baked in at build time), then:

```bash
npm run deploy
```

Finally, in **Supabase → Authentication → URL Configuration**, add the
workers.dev URL (and later the real domain) to the redirect URLs so Google
sign-in works.

Try the production build locally first with `npm run preview`
(<http://localhost:8787>).

---

## 8. Moving to artssports.com later

1. Add `artssports.com` to Cloudflare (change its nameservers to Cloudflare's).
2. Worker → **Settings → Domains & Routes** → add `artssports.com`.
3. R2 bucket → **Settings → Custom Domains** → add `media.artssports.com`.
4. Update `.env` and the Worker secret:
   `R2_PUBLIC_URL=https://media.artssports.com`,
   `NEXT_PUBLIC_SITE_URL=https://artssports.com` (in `.env.production.local`).
5. `node scripts/r2-set-media-prefix.mjs` (rewrites image URLs in the database).
6. `npm run deploy`.
7. Add the new domain to Supabase's redirect URLs.

## After the move is verified

- Remove the `TIGRIS_*` lines from `.env`.
- Delete the old Tigris bucket and the Vercel project once nothing points at
  them.

---

## 9. Two sites: main + dev

| Branch | Worker | Address | Database |
| --- | --- | --- | --- |
| `main` | `arts-sports` | https://arts-sports.arts-sports.workers.dev (later artssports.com) | live Supabase |
| `dev` | `arts-sports-dev` (wrangler `env.dev`) | https://arts-sports-dev.arts-sports.workers.dev | separate dev Supabase |

Work on `dev`, check it on the dev site, then merge `dev` → `main` to release.
`.github/workflows/deploy.yml` builds and deploys on every push to either branch.

### One-time setup

1. **Dev database.** Create a new Supabase project (free). Then build its schema
   from the migrations (`SUPABASE_PROJECT_REF` = the new project's ref; the
   script skips the one-off test file):

   ```bash
   SUPABASE_PROJECT_REF=<dev-ref> SUPABASE_ACCESS_TOKEN=... node scripts/apply-sql.mjs
   ```

   Never run this without `SUPABASE_PROJECT_REF` when you mean dev: the default
   is the live project. Demo data for dev:
   `SUPABASE_PROJECT_REF=<dev-ref> node --env-file=.env.dev.local scripts/demo-data.mjs realistic`
   (check the script reads the dev keys first). In the dev project:
   Authentication → URL Configuration → add the dev address; create your admin user.
2. **Dev page cache bucket:** `npx wrangler r2 bucket create artssports-next-cache-dev`.
3. **Cloudflare API token:** dashboard → My Profile → API Tokens → template
   "Edit Cloudflare Workers" (it includes R2 + Workers). Note the Account ID.
4. **GitHub** → repo Settings:
   - Secrets and variables → Actions → *Repository secrets*:
     `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
   - Environments → create `production` and `dev`. In each, add secret
     `APP_ENV` = the whole env file for that site (same lines as `.env.local`).
     - production: the current `.env.local` + `.env.production.local` values.
     - dev: dev Supabase URL/keys, `NEXT_PUBLIC_SITE_URL=https://arts-sports-dev.arts-sports.workers.dev`,
       `SITE_NOINDEX=1`. Leave out pixel / CAPI / GA keys, payment gateway,
       courier and IndexNow keys so tests never send real events, charges or parcels.
       R2 keys may be the same (dev uploads land in the same media bucket under new ids).
   - Optional: under the `production` environment add "Required reviewers" so a
     push to main waits for your click before going live.

Manual deploy still works from this computer: `npm run deploy` = production
(uses `.env.local` / `.env.production.local`). Don't deploy dev by hand with
those files: they would bake the live keys into the dev site.
