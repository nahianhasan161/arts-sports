"use client";

import { useEffect, useState } from "react";
import { isChunkError, reloadOnce } from "./load-chunk";

/**
 * For the error screens (app/error.tsx, app/global-error.tsx): the page is
 * already gone, so load it again by itself once. `waiting` is true until that
 * is decided, so a shopper sees "one moment" and not an error that fixes itself.
 * With no internet it waits for the connection and reloads then.
 */
export function useErrorRecovery(error: unknown): { waiting: boolean; retry: () => void } {
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    console.error(isChunkError(error) ? "Part of the site did not load:" : "Page error:", error);
    if (navigator.onLine === false) {
      setWaiting(false);
      const back = () => window.location.reload();
      window.addEventListener("online", back);
      return () => window.removeEventListener("online", back);
    }
    setWaiting(reloadOnce());
  }, [error]);
  // Never the `reset` Next.js passes: it draws the same failed page again.
  return { waiting, retry: () => window.location.reload() };
}
