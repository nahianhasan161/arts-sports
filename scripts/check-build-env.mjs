// Runs before `next build` (package.json "build").
//
// NEXT_PUBLIC_* values are baked into the browser JS at build time. A build
// made without them deploys fine but breaks sign-in for every visitor (the
// browser Supabase client is null). That happened repeatedly when Cloudflare's
// own Git build (no env file) deployed over the GitHub Actions one.
// So refuse to build at all: a failed build never reaches the live site.
// Prints names only, never values.
import nextEnv from "@next/env";

process.env.NODE_ENV ??= "production";
nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error() {} });

const required = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const missing = required.filter((k) => !process.env[k]);

if (missing.length) {
  console.error(
    `\nBuild stopped: ${missing.join(", ")} not set.\n` +
      "Without them Google/email sign-in is broken on the built site.\n" +
      "Put them in .env.local (local) or the APP_ENV secret (GitHub Actions deploy).\n" +
      "Deploys go through GitHub Actions only: push to main.\n",
  );
  process.exit(1);
}
