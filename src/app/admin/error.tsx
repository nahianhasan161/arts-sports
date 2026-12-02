"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { useT } from "@/i18n/client";

/**
 * Error screen for both admin apps (shown inside the admin gate, so the menus
 * stay). The storefront's app/error.tsx talks to shoppers; this one is for
 * staff at the counter:
 *
 *   - After a deploy an open tab can ask for JS files that no longer exist
 *     (ChunkLoadError): reload once.
 *   - Anything else (often a request cut off by the free plan's CPU limit):
 *     try the screen again once by itself after 1.5 s.
 *   - Still broken: show the real error line, so a photo of the screen says
 *     what failed.
 */
const CHUNK = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|is not a function/;

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useT();
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    console.error("Admin screen error:", error);
    const msg = `${error?.name ?? ""} ${error?.message ?? ""}`;
    const once = (key: string, windowMs: number) => {
      try {
        const last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last < windowMs) return false;
        sessionStorage.setItem(key, String(Date.now()));
        return true;
      } catch {
        return false;
      }
    };
    if (CHUNK.test(msg) && once("chunk-reload-at", 30_000)) {
      window.location.reload();
      return;
    }
    if (once(`admin-retry:${location.pathname}`, 20_000)) {
      setRetrying(true);
      const timer = setTimeout(() => {
        setRetrying(false);
        reset();
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [error, reset]);

  return (
    <div className="flex min-h-[60vh] w-full items-center justify-center bg-surface p-6">
      <div className="w-full max-w-md rounded-lg border border-border-light bg-surface-card p-6 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-badge-discount/10 text-badge-discount">
          {retrying ? <RotateCw className="h-6 w-6 animate-spin" /> : <AlertTriangle className="h-6 w-6" />}
        </div>
        <h1 className="mb-2 text-lg font-bold text-on-surface">{t("admin.crash.title")}</h1>
        <p className="mb-5 text-sm text-on-surface-variant">{retrying ? t("admin.crash.retrying") : t("admin.crash.text")}</p>
        {!retrying && (
          <div className="flex flex-wrap justify-center gap-2">
            <button onClick={reset} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
              {t("admin.crash.retry")}
            </button>
            <button onClick={() => window.location.reload()} className="rounded-lg border border-border-light bg-surface-card px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-subtle">
              {t("admin.crash.reload")}
            </button>
            <a href="/admin/offline" className="rounded-lg border border-border-light bg-surface-card px-4 py-2 text-sm font-semibold text-on-surface hover:bg-surface-subtle">
              {t("admin.crash.home")}
            </a>
          </div>
        )}
        <p className="mt-5 break-words font-mono text-[11px] text-on-surface-variant">
          {(error?.name || "Error") + ": " + (error?.message || "unknown")}
          {error?.digest ? ` · ${error.digest}` : ""}
        </p>
      </div>
    </div>
  );
}
