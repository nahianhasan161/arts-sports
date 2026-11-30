"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/i18n/client";

/**
 * A record page (Odoo style): an action bar with a status bar on the right, a
 * "sheet" (doc type, big title, label/value grid, tabs, lines, totals bottom-right),
 * smart buttons for related records, and a history timeline beside it.
 */

export const kitBtn =
  "inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap";
export const kitPrimary = `${kitBtn} bg-primary text-primary-foreground hover:opacity-90`;
export const kitSecondary = `${kitBtn} border border-border-light bg-surface-card text-on-surface hover:bg-surface-subtle`;
export const kitGold = `${kitBtn} bg-accent-gold text-rail hover:brightness-105`;

/** Form on the left, history on the right (below on narrow screens). */
export function RecordLayout({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className={`grid gap-4 items-start ${aside ? "xl:grid-cols-[minmax(0,1fr)_24rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]" : ""}`}>
      <div className="min-w-0 flex flex-col gap-3">{children}</div>
      {aside && <aside className="min-w-0 xl:sticky xl:top-0">{aside}</aside>}
    </div>
  );
}

/** Buttons on the left, the status bar on the right. */
export function ActionBar({ children, status }: { children?: ReactNode; status?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      {status && <div className="ml-auto">{status}</div>}
    </div>
  );
}

/** Chevron steps: New › Paid › Posted. Steps before the current one are done. */
export function StatusBar({ steps, current, tone = "default" }: { steps: { id: string; label: string }[]; current: string; tone?: "default" | "bad" }) {
  const at = steps.findIndex((s) => s.id === current);
  return (
    <ol className="inline-flex items-stretch rounded-lg border border-border-light bg-surface-card overflow-hidden text-xs font-semibold" aria-label="Status">
      {steps.map((s, i) => {
        const on = i === at;
        return (
          <li
            key={s.id}
            aria-current={on ? "step" : undefined}
            className={`relative flex items-center h-8 pl-4 pr-3 first:pl-3 ${
              on ? (tone === "bad" ? "bg-badge-discount text-white" : "bg-primary text-primary-foreground") : i < at ? "text-on-surface-variant" : "text-text-muted"
            }`}
            style={i < steps.length - 1 ? { clipPath: "polygon(0 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 0 100%)", marginRight: -6, zIndex: steps.length - i } : undefined}
          >
            <span className="whitespace-nowrap">{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The white card that holds the record. `ribbon` = a diagonal band in the corner (PAID). */
export function Sheet({ children, ribbon, ribbonTone = "good" }: { children: ReactNode; ribbon?: string; ribbonTone?: "good" | "bad" | "warn" }) {
  const tones = { good: "bg-emerald-600", bad: "bg-badge-discount", warn: "bg-amber-500" };
  return (
    <section className="relative overflow-hidden rounded-lg border border-border-light bg-surface-card">
      {ribbon && (
        <div className="pointer-events-none absolute right-0 top-0 h-24 w-24 overflow-hidden" aria-hidden>
          <span className={`absolute right-[-34px] top-[18px] w-[140px] rotate-45 text-center text-[11px] font-bold uppercase tracking-wider text-white py-1 shadow ${tones[ribbonTone]}`}>{ribbon}</span>
        </div>
      )}
      <div className="p-4 sm:p-6">{children}</div>
    </section>
  );
}

export function SheetTitle({ kind, title, sub }: { kind?: string; title: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4 pr-16">
      {kind && <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">{kind}</p>}
      <h2 className="font-display text-2xl sm:text-3xl font-bold text-on-surface leading-tight">{title}</h2>
      {sub && <div className="mt-1 text-sm text-text-muted">{sub}</div>}
    </div>
  );
}

/** Two columns of label → value. */
export function FieldGrid({ children }: { children: ReactNode }) {
  return <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2 text-sm">{children}</dl>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 items-baseline">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-on-surface min-w-0 break-words">{children ?? <span className="text-text-muted">—</span>}</dd>
    </div>
  );
}

/** Stat buttons for related records: icon, label, number. */
export function SmartButtons({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>;
}

export function SmartButton({ icon: Icon, label, value, href, onClick, tone }: { icon: React.ComponentType<{ className?: string }>; label: string; value: ReactNode; href?: string; onClick?: () => void; tone?: "bad" }) {
  const body = (
    <>
      <Icon className={`w-5 h-5 shrink-0 ${tone === "bad" ? "text-badge-discount" : "text-gold-ink"}`} />
      <span className="flex flex-col text-left leading-tight min-w-0">
        <span className={`text-sm font-bold tabular-nums ${tone === "bad" ? "text-badge-discount" : "text-on-surface"}`}>{value}</span>
        <span className="text-[11px] text-text-muted truncate">{label}</span>
      </span>
    </>
  );
  const cls = "inline-flex items-center gap-2.5 min-w-[8.5rem] rounded-lg border border-border-light bg-surface-card px-3 py-1.5 hover:bg-surface-subtle";
  if (href)
    return (
      <Link href={href} className={cls}>
        {body}
      </Link>
    );
  return (
    <button type="button" onClick={onClick} disabled={!onClick} className={`${cls} disabled:hover:bg-surface-card`}>
      {body}
    </button>
  );
}

/** Notebook tabs inside the sheet. */
export function Notebook({ tabs }: { tabs: { id: string; label: ReactNode; content: ReactNode; hidden?: boolean }[] }) {
  const shown = tabs.filter((t) => !t.hidden);
  const [on, setOn] = useState(shown[0]?.id);
  const current = shown.find((t) => t.id === on) ?? shown[0];
  return (
    <div className="mt-5">
      <div role="tablist" className="flex gap-1 border-b border-border-light overflow-x-auto no-scrollbar">
        {shown.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={t.id === current?.id}
            onClick={() => setOn(t.id)}
            className={`px-3 py-2 -mb-px text-sm font-semibold border-b-2 whitespace-nowrap ${t.id === current?.id ? "border-accent-gold text-on-surface" : "border-transparent text-text-muted hover:text-on-surface"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="pt-3">
        {current?.content}
      </div>
    </div>
  );
}

/** The money block at the bottom right of a sheet. */
export function Totals({ rows }: { rows: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: "bad" | "muted"; hidden?: boolean }[] }) {
  return (
    <dl className="ml-auto mt-4 w-full max-w-xs flex flex-col gap-1 text-sm">
      {rows
        .filter((r) => !r.hidden)
        .map((r, i) => (
          <div key={i} className={`flex justify-between gap-4 ${r.strong ? "border-t border-border-light pt-1.5 mt-0.5 text-base font-bold text-on-surface" : r.tone === "bad" ? "text-badge-discount" : "text-on-surface-variant"}`}>
            <dt>{r.label}</dt>
            <dd className="tabular-nums whitespace-nowrap">{r.value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** A soft coloured pill for a status. */
export function StatusPill({ tone, children }: { tone: "good" | "info" | "warn" | "bad" | "muted"; children: ReactNode }) {
  const tones = {
    good: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    info: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
    warn: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
    bad: "bg-badge-discount/10 text-badge-discount",
    muted: "bg-surface-container text-on-surface-variant",
  };
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${tones[tone]}`}>{children}</span>;
}

/** "3 / 31 ‹ ›": step to the record before or after without going back to the list. */
export function RecordPager({ index, total, prevHref, nextHref }: { index: number; total: number; prevHref?: string; nextHref?: string }) {
  const { t } = useT();
  const cls = "h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border-light bg-surface-card text-on-surface-variant hover:bg-surface-subtle aria-disabled:opacity-30 aria-disabled:pointer-events-none";
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-text-muted tabular-nums mr-1">
        {index + 1} / {total}
      </span>
      <Link href={prevHref ?? "#"} aria-disabled={!prevHref} aria-label={t("admin.kit.prevRecord")} title={t("admin.kit.prevRecord")} className={cls}>
        <ChevronLeft className="w-4 h-4" />
      </Link>
      <Link href={nextHref ?? "#"} aria-disabled={!nextHref} aria-label={t("admin.kit.nextRecord")} title={t("admin.kit.nextRecord")} className={cls}>
        <ChevronRight className="w-4 h-4" />
      </Link>
    </div>
  );
}

export interface TimelineEntry {
  id: string;
  at: string;
  who?: string;
  icon?: React.ComponentType<{ className?: string }>;
  title: ReactNode;
  lines?: ReactNode[];
  tone?: "good" | "bad" | "info";
}

/** The history beside a record: newest first, a divider for each day, who did what. */
export function Timeline({ entries, title, empty }: { entries: TimelineEntry[]; title?: string; empty?: string }) {
  const { t, locale } = useT();
  const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(locale === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" });
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });
  // Newest first; a day divider above the first entry of each day.
  const sorted = [...entries]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((e, i, all) => ({ e, day: fmtDay(e.at), divider: i === 0 || fmtDay(all[i - 1].at) !== fmtDay(e.at) }));
  const tones = { good: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400", bad: "bg-badge-discount/15 text-badge-discount", info: "bg-sky-500/15 text-sky-700 dark:text-sky-400" };
  return (
    <section className="rounded-lg border border-border-light bg-surface-card p-4">
      <h3 className="text-sm font-bold text-on-surface mb-3">{title ?? t("admin.kit.history")}</h3>
      {!sorted.length && <p className="text-xs text-text-muted">{empty ?? t("admin.kit.noHistory")}</p>}
      <ol className="flex flex-col gap-3">
        {sorted.map(({ e, day, divider }) => {
          const Icon = e.icon;
          return (
            <li key={e.id}>
              {divider && (
                <div className="flex items-center gap-2 my-1 text-[11px] font-semibold text-text-muted">
                  <span className="h-px flex-1 bg-border-light" />
                  {day}
                  <span className="h-px flex-1 bg-border-light" />
                </div>
              )}
              <div className="flex gap-2.5">
                <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${e.tone ? tones[e.tone] : "bg-surface-container text-on-surface-variant"}`}>
                  {Icon ? <Icon className="w-3.5 h-3.5" /> : <span className="text-xs font-bold uppercase">{(e.who ?? "?").slice(0, 1)}</span>}
                </span>
                <div className="min-w-0 text-sm">
                  <p className="text-xs text-text-muted">
                    {e.who && <b className="font-semibold text-on-surface-variant">{e.who}</b>}
                    {e.who && " · "}
                    {fmtTime(e.at)}
                  </p>
                  <div className="text-on-surface">{e.title}</div>
                  {e.lines?.filter(Boolean).length ? (
                    <ul className="mt-0.5 text-xs text-on-surface-variant list-disc pl-4">
                      {e.lines.filter(Boolean).map((l, i) => (
                        <li key={i}>{l}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
