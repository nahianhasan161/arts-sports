"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Loader2, Square, X } from "lucide-react";
import { useT } from "@/i18n/client";

/**
 * Bulk actions for admin lists: tick rows, then act on all of them.
 *
 * `useSelection(ids)` keeps the ticked ids (only ones still on screen),
 * `useBulkRunner()` does the work one row at a time, in the browser, through
 * the same API the single-row buttons use. One at a time on purpose: each
 * request stays small for the Worker's CPU limit, the AI is asked once per
 * row, and staff see each result and can stop half way.
 */

export function useSelection(ids: string[]) {
  const [raw, setRaw] = useState<Set<string>>(new Set());
  const key = ids.join("\n");

  // Only rows still on screen count: a row that left the list (filter,
  // reload) is never acted on unseen.
  const selected = useMemo(() => {
    const visible = new Set(key ? key.split("\n") : []);
    return new Set([...raw].filter((id) => visible.has(id)));
  }, [raw, key]);

  const toggle = useCallback(
    (id: string) =>
      setRaw(() => {
        const next = new Set(selected);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [selected],
  );

  const allOn = ids.length > 0 && ids.every((id) => selected.has(id));
  const toggleAll = useCallback(() => setRaw(allOn ? new Set() : new Set(ids)), [allOn, ids]);
  const clear = useCallback(() => setRaw(new Set()), []);
  const set = useCallback((list: string[]) => setRaw(new Set(list)), []);

  return {
    selected,
    count: selected.size,
    has: (id: string) => selected.has(id),
    toggle,
    toggleAll,
    clear,
    set,
    allOn,
    someOn: selected.size > 0 && !allOn,
  };
}

export type Selection = ReturnType<typeof useSelection>;

/** Tick box for one row. */
export function RowCheck({ checked, onChange, label, className = "" }: { checked: boolean; onChange: () => void; label: string; className?: string }) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
      className={`h-4 w-4 cursor-pointer accent-[rgb(var(--c-primary))] ${className}`}
    />
  );
}

/** Tick box for "all rows on this page". */
export function AllCheck({ sel, className = "" }: { sel: Selection; className?: string }) {
  const { t } = useT();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = sel.someOn;
  }, [sel.someOn]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={sel.allOn}
      onChange={sel.toggleAll}
      aria-label={t("admin.bulk.selectAll")}
      title={t("admin.bulk.selectAll")}
      className={`h-4 w-4 cursor-pointer accent-[rgb(var(--c-primary))] ${className}`}
    />
  );
}

/** What one row's work gave. */
export type StepResult = "ok" | "skipped" | { error: string; stop?: boolean };

interface RunState {
  label: string;
  total: number;
  done: number;
  ok: number;
  skipped: number;
  failed: { name: string; error: string }[];
  running: boolean;
  stopped: boolean;
}

export function useBulkRunner() {
  const [state, setState] = useState<RunState | null>(null);
  const stopRef = useRef(false);

  const run = useCallback(async <T,>(label: string, items: T[], name: (item: T) => string, step: (item: T, stopped: () => boolean) => Promise<StepResult>) => {
    stopRef.current = false;
    const s: RunState = { label, total: items.length, done: 0, ok: 0, skipped: 0, failed: [], running: true, stopped: false };
    setState({ ...s });
    for (const item of items) {
      if (stopRef.current) {
        s.stopped = true;
        break;
      }
      let r: StepResult;
      try {
        r = await step(item, () => stopRef.current);
      } catch (err) {
        r = { error: err instanceof Error ? err.message : String(err) };
      }
      s.done += 1;
      if (r === "ok") s.ok += 1;
      else if (r === "skipped") s.skipped += 1;
      else {
        s.failed = [...s.failed, { name: name(item), error: r.error }];
        // e.g. the day's free AI is used up: the rest would fail the same way.
        if (r.stop) {
          s.stopped = s.done < s.total;
          setState({ ...s });
          break;
        }
      }
      setState({ ...s });
    }
    s.running = false;
    setState({ ...s });
    return s;
  }, []);

  /** Show the result of work done elsewhere (e.g. the reject dialog) in the same bar. */
  const report = useCallback((label: string, total: number, ok: number, skipped: number, failed: { name: string; error: string }[]) => {
    setState({ label, total, done: total, ok, skipped, failed, running: false, stopped: false });
  }, []);

  const stop = useCallback(() => {
    stopRef.current = true;
  }, []);
  const reset = useCallback(() => setState(null), []);

  return { state, run, report, stop, reset, busy: Boolean(state?.running) };
}

export type BulkRunner = ReturnType<typeof useBulkRunner>;

/**
 * Floating bar at the bottom of the screen while rows are ticked or a run is
 * going: count, the page's actions, then progress and what failed.
 */
export function BulkBar({ sel, runner, children }: { sel: Selection; runner: BulkRunner; children: ReactNode }) {
  const { t } = useT();
  const s = runner.state;
  if (sel.count === 0 && !s) return null;
  const pct = s && s.total > 0 ? Math.round((s.done / s.total) * 100) : 0;

  return (
    <div className="fixed inset-x-0 bottom-3 z-40 flex justify-center px-3 pointer-events-none" role="region" aria-label={t("admin.bulk.region")}>
      <div className="pointer-events-auto w-full max-w-3xl rounded-xl border border-border-light bg-surface-card shadow-2xl">
        {s && (
          <div className="border-b border-border-light px-4 py-3 text-sm" aria-live="polite">
            <div className="flex items-center gap-2">
              {s.running ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              <span className="flex-1 font-semibold text-on-surface">
                {s.running
                  ? t("admin.bulk.working", { label: s.label, done: s.done, total: s.total })
                  : t("admin.bulk.finished", { label: s.label, ok: s.ok, skipped: s.skipped, failed: s.failed.length })}
              </span>
              {s.running ? (
                <button type="button" onClick={runner.stop} className="inline-flex items-center gap-1 rounded-lg border border-border-light px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface-subtle">
                  <Square className="h-3 w-3" /> {t("admin.bulk.stop")}
                </button>
              ) : (
                <button type="button" onClick={runner.reset} className="rounded-lg p-1 text-text-muted hover:bg-surface-subtle" aria-label={t("admin.bulk.close")}>
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
            </div>
            {s.stopped && !s.running && <p className="mt-2 text-xs text-text-muted">{t("admin.bulk.stopped", { done: s.done, total: s.total })}</p>}
            {s.failed.length > 0 && (
              <details className="mt-2 text-xs" open={!s.running && s.failed.length <= 5}>
                <summary className="cursor-pointer font-semibold text-badge-discount">{t("admin.bulk.failedList", { n: s.failed.length })}</summary>
                <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-on-surface-variant">
                  {s.failed.map((f, i) => (
                    <li key={i}>
                      <span className="font-semibold">{f.name}</span>: {f.error}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {sel.count > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <span className="text-sm font-bold text-on-surface">{t("admin.bulk.selected", { n: sel.count })}</span>
            <button type="button" onClick={sel.clear} disabled={runner.busy} className="text-xs font-semibold text-text-muted hover:text-primary disabled:opacity-50">
              {t("admin.bulk.clear")}
            </button>
            <span className="mx-1 h-5 w-px bg-border-light" />
            <div className="flex flex-1 flex-wrap items-center gap-2">{children}</div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Button style for the bar. */
export const bulkBtn =
  "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 border-border-light text-on-surface hover:bg-surface-subtle";
export const bulkBtnDanger =
  "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 border-badge-discount/40 text-badge-discount hover:bg-badge-discount/10";

type SendResult = { ok: boolean; status: number; busy: boolean; data: Record<string, unknown>; error: string };

/**
 * "No point asking again today": the day's AI is used up (429) or the AI is
 * not set up (503 from the app). Not the guard's "server busy" 503 (the site
 * Worker hit its CPU limit), which passes in a few seconds.
 */
export const isLimit = (r: Pick<SendResult, "status" | "busy">) => !r.busy && (r.status === 429 || r.status === 503);

// Waits before asking again after the guard's "server busy" (workers/guard/index.js).
// Spread out: the free plan cuts a Worker off for a short while after it goes over.
const BUSY_WAITS = [2000, 5000, 10000];

/**
 * POST/PUT/PATCH JSON, error line from the API, and the status code.
 * `retryBusy`: ask again after "server busy". Only for requests that are safe to
 * repeat (AI text that overwrites itself, setting a field): the first try may
 * have done the work before the Worker was cut off. Pass the runner's `stopped`
 * so the Stop button also ends the waiting.
 */
export async function send(url: string, body: unknown, method = "POST", opts: { retryBusy?: boolean; stopped?: () => boolean } = {}): Promise<SendResult> {
  for (let attempt = 0; ; attempt++) {
    let r: SendResult;
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
      const data = ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
      const busy = res.status === 503 && data.code === "server_busy";
      r = { ok: res.ok, status: res.status, busy, data, error: typeof data.error === "string" ? data.error : `Request failed (${res.status})` };
    } catch {
      return { ok: false, status: 0, busy: false, data: {}, error: "No connection." };
    }
    if (!r.busy || !opts.retryBusy || attempt >= BUSY_WAITS.length) return r;
    for (const until = Date.now() + BUSY_WAITS[attempt]; Date.now() < until; ) {
      if (opts.stopped?.()) return r;
      await new Promise((done) => setTimeout(done, Math.min(200, until - Date.now())));
    }
  }
}

/** Download rows as a CSV file (Excel opens it; BOM so Bangla shows right). */
export function downloadCsv(fileName: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Memo helper: ids of a list. */
export function useIds<T extends { id: string }>(rows: T[]) {
  return useMemo(() => rows.map((r) => r.id), [rows]);
}
