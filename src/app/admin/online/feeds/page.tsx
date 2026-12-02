"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useT } from "@/i18n/client";
import { card } from "@/components/admin/pos/api";

/**
 * Product catalogue links for social media and Google. The feeds themselves
 * are /feeds/meta.xml + /api/feeds/meta (same Meta items as XML / CSV) and
 * /feeds/google.xml (RSS with g: tags); all
 * are built on request from the live catalogue (lib/feeds/items.ts), so the
 * platforms' scheduled fetch keeps their catalogue up to date.
 */
const FEEDS = [
  {
    id: "meta",
    links: [
      { format: "XML", path: "/feeds/meta.xml" },
      { format: "CSV", path: "/api/feeds/meta" },
    ],
  },
  { id: "google", links: [{ format: "XML", path: "/feeds/google.xml" }] },
  { id: "tiktok", links: [{ format: "XML", path: "/feeds/google.xml" }] },
  { id: "pinterest", links: [{ format: "XML", path: "/feeds/google.xml" }] },
] as const;

const noop = () => () => {};

export default function FeedsPage() {
  const { t } = useT();
  // The address this admin is open on is the public site address.
  const origin = useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "",
  );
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

      {FEEDS.map((f) => (
        <section key={f.id} className={`${card} p-4 space-y-3`}>
          <div>
            <h2 className="font-bold text-primary">
              {t(`admin.feeds.${f.id}.name`)}
            </h2>
            <p className="text-xs text-text-muted mt-0.5">
              {t(`admin.feeds.${f.id}.use`)}
            </p>
          </div>

          {f.links.map((l) => {
            const key = `${f.id}-${l.format}`;
            const url = `${origin}${l.path}`;
            return (
              <div key={key} className="flex flex-wrap items-center gap-2">
                {f.links.length > 1 && (
                  <span className="w-9 text-[11px] font-bold text-text-muted">
                    {l.format}
                  </span>
                )}
                <code className="flex-1 min-w-0 truncate rounded border border-border-light bg-surface-subtle px-2.5 py-2 text-xs">
                  {url}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(key, url)}
                  className="h-9 px-3 rounded bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary-container"
                >
                  {copied === key ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied === key
                    ? t("admin.feeds.copied")
                    : t("admin.feeds.copy")}
                </button>
                <a
                  href={l.path}
                  target="_blank"
                  rel="noreferrer"
                  className="h-9 px-3 rounded border border-border-light text-xs font-semibold inline-flex items-center gap-1.5 text-on-surface hover:bg-surface-subtle"
                >
                  <ExternalLink className="w-3.5 h-3.5" />{" "}
                  {t("admin.feeds.open")}
                </a>
              </div>
            );
          })}
          {f.links.length > 1 && (
            <p className="text-[11px] text-text-muted">
              {t("admin.feeds.either")}
            </p>
          )}

          <div>
            <p className="text-xs font-semibold">{t("admin.feeds.steps")}</p>
            <ol className="mt-1 list-decimal pl-5 text-xs text-text-muted space-y-0.5">
              <li>{t(`admin.feeds.${f.id}.s1`)}</li>
              <li>{t(`admin.feeds.${f.id}.s2`)}</li>
              <li>{t(`admin.feeds.${f.id}.s3`)}</li>
            </ol>
          </div>
        </section>
      ))}

      <p className="text-xs text-text-muted">{t("admin.feeds.note")}</p>
    </div>
  );
}
