/**
 * Puts the deploy's env values into process.env before any route module
 * loads (several read process.env at import time). The values come from the
 * same env file the Next.js build uses (.env.production.local in CI), baked in
 * by scripts/build-shop-api.mjs as the virtual module "shop-api-env" — the same
 * way OpenNext bakes them into the site Worker.
 */
import ENV from "shop-api-env";

const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
if (proc) {
  proc.env = proc.env ?? {};
  for (const [k, v] of Object.entries(ENV)) if (proc.env[k] === undefined) proc.env[k] = v;
  if (!proc.env.NODE_ENV) proc.env.NODE_ENV = "production";
}
