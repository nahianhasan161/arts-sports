import { requestContext } from "./context";

/**
 * Stand-in for `@opennextjs/cloudflare` in the API Workers: getCloudflareContext()
 * gives the running Worker's bindings (e.g. the Workers AI binding `AI` that
 * lib/ai/cloudflare.ts looks for). Outside a request it throws, as the real one
 * does, and callers fall back (REST API, S3...).
 */
export function getCloudflareContext() {
  const store = requestContext.getStore();
  if (!store) throw new Error("getCloudflareContext() called outside a request");
  return { env: store.env ?? {}, ctx: { waitUntil: store.waitUntil }, cf: undefined };
}
