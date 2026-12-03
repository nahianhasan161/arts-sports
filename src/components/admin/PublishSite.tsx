"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Rocket, XCircle } from "lucide-react";
import { useT } from "@/i18n/client";
import { api } from "@/components/admin/pos/api";

type Run = { status: string; conclusion: string | null; created_at: string; url: string };

/**
 * "Publish site" card. Shoppers get the storefront from files saved at each
 * deploy (no Next.js Worker run, Workers Free 10 ms CPU limit), so product,
 * price and content edits show on the site after the next deploy. Live price
 * and stock on product pages update by themselves. API: /api/admin/publish.
 * Hidden when publishing is not set up (GITHUB_PUBLISH_* env).
 */
export function PublishSite() {
  const { t } = useT();
  const [ready, setReady] = useState<boolean | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    const res = await api<{ ready: boolean; runs: Run[] }>("/api/admin/publish");
    if (res.ok) {
      setReady(res.data.ready);
      setRuns(res.data.runs ?? []);
    } else setReady(false);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);

  const latest = runs[0];
  const running = latest && latest.status !== "completed";

  // While a deploy runs, look again every 20 s.
  useEffect(() => {
    if (!running && !sent) return;
    const id = setInterval(() => void load(), 20000);
    return () => clearInterval(id);
  }, [running, sent, load]);

  if (!ready) return null;

  const publish = async () => {
    setBusy(true);
    setError(null);
    const res = await api("/api/admin/publish", {});
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSent(true);
    setTimeout(() => void load(), 4000);
  };

  const when = latest ? new Date(latest.created_at).toLocaleString() : "";

  return (
    <div className="rounded-2xl border border-border-light bg-surface-card p-4 flex flex-wrap items-center gap-3">
      <Rocket className="h-5 w-5 text-primary shrink-0" />
      <div className="flex-1 min-w-[220px]">
        <p className="text-sm font-bold text-on-surface">{t("admin.publish.title")}</p>
        <p className="text-xs text-text-muted">{t("admin.publish.desc")}</p>
        {latest && (
          <p className="mt-1 text-xs flex items-center gap-1.5 text-on-surface">
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            ) : latest.conclusion === "success" ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
            ) : (
              <XCircle className="h-3.5 w-3.5 text-badge-discount" />
            )}
            {running ? t("admin.publish.running") : latest.conclusion === "success" ? t("admin.publish.done") : t("admin.publish.failed")}
            <span className="text-text-muted">· {when}</span>
            <a href={latest.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center text-text-muted hover:text-primary" aria-label="GitHub">
              <ExternalLink className="h-3 w-3" />
            </a>
          </p>
        )}
        {error && <p className="mt-1 text-xs text-badge-discount">{error}</p>}
      </div>
      <button
        type="button"
        onClick={publish}
        disabled={busy}
        className="h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {running || sent ? t("admin.publish.again") : t("admin.publish.button")}
      </button>
    </div>
  );
}
