"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useT } from "@/i18n/client";
import { card } from "@/components/admin/pos/api";

/**
 * Product catalogue links for social media and Google. The feeds themselves
 * are /api/feeds/meta (CSV) and /feeds/google.xml (RSS with g: tags); both
 * are built on request from the live catalogue (lib/feeds/items.ts), so the
 * platforms' scheduled fetch keeps their catalogue up to date.
 */
const FEEDS = [
  { id: "meta", path: "/api/feeds/meta" },
  { id: "google", path: "/feeds/google.xml" },
  { id: "tiktok", path: "/feeds/google.xml" },
  { id: "pinterest", path: "/feeds/google.xml" },
] as const;

const noop = () => () => {};

export default function FeedsPage() {
  const { t } = useT();
  // The address this admin is open on is the public site address.
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt(t("admin.feeds.copy"), url);
    }
    setCopied(id);
    setTimeout(() => setCopied((c) => (c === id ? null : c)), 2000);
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <p className="text-sm text-text-muted">{t("admin.feeds.intro")}</p>

      {FEEDS.map((f) => {
        const url = `${origin}${f.path}`;
        return (
          <section key={f.id} className={`${card} p-4 space-y-3`}>
            <div>
              <h2 className="font-bold text-primary">{t(`admin.feeds.${f.id}.name`)}</h2>
              <p className="text-xs text-text-muted mt-0.5">{t(`admin.feeds.${f.id}.use`)}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 min-w-0 truncate rounded border border-border-light bg-surface-subtle px-2.5 py-2 text-xs">{url}</code>
              <button
                type="button"
                onClick={() => void copy(f.id, url)}
                className="h-9 px-3 rounded bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary-container"
              >
                {copied === f.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === f.id ? t("admin.feeds.copied") : t("admin.feeds.copy")}
              </button>
              <a
                href={f.path}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3 rounded border border-border-light text-xs font-semibold inline-flex items-center gap-1.5 text-on-surface hover:bg-surface-subtle"
              >
                <ExternalLink className="w-3.5 h-3.5" /> {t("admin.feeds.open")}
              </a>
            </div>

            <div>
              <p className="text-xs font-semibold">{t("admin.feeds.steps")}</p>
              <ol className="mt-1 list-decimal pl-5 text-xs text-text-muted space-y-0.5">
                <li>{t(`admin.feeds.${f.id}.s1`)}</li>
                <li>{t(`admin.feeds.${f.id}.s2`)}</li>
                <li>{t(`admin.feeds.${f.id}.s3`)}</li>
              </ol>
            </div>
          </section>
        );
      })}

      <p className="text-xs text-text-muted">{t("admin.feeds.note")}</p>
    </div>
  );
}
