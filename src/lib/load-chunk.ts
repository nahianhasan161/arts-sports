/**
 * Parts of the site that are downloaded only when needed (the cart drawer, the
 * next page's code) can fail to arrive: a weak phone connection, or a tab that
 * was open while a new version went live. React keeps such a failure for good,
 * so re-rendering ("reset") can never bring the part back; only asking for the
 * file again, or a fresh page load, can.
 */

const WAITS = [400, 1200, 2500];

/** `import()` that asks again a few times before giving up. For next/dynamic. */
export async function loadChunk<T>(load: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await load();
    } catch (err) {
      if (i >= WAITS.length) throw err;
      await new Promise((r) => setTimeout(r, WAITS[i]));
    }
  }
}

/** A part of the site did not arrive (not a bug in the page itself). */
export function isChunkError(error: unknown): boolean {
  const e = error as { name?: string; message?: string; stack?: string } | null | undefined;
  const msg = `${e?.name ?? ""} ${e?.message ?? ""}`;
  if (/ChunkLoadError|Loading (CSS )?chunk|dynamically imported module/i.test(msg)) return true;
  // A new page asking an old file for a module it does not have.
  return /is not a function/.test(msg) && String(e?.stack ?? "").includes("webpack");
}

/**
 * Reload the page, at most once in 30 seconds so a lasting failure cannot loop.
 * Returns whether it reloads. The bag is kept on the device, so nothing is lost.
 */
export function reloadOnce(): boolean {
  try {
    const key = "chunk-reload-at";
    if (Date.now() - Number(sessionStorage.getItem(key) || 0) < 30_000) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false; // storage blocked: no way to tell a loop, so leave it to the button
  }
  window.location.reload();
  return true;
}
