"use client";

import { useRef } from "react";
import { Check, ChevronDown, Filter, Layers, Search, X } from "lucide-react";
import { useT } from "@/i18n/client";
import { usePopover } from "./Menu";

/**
 * One search box for everything (Odoo style): type and press Enter to search;
 * the ▾ opens Filters and Group by. What is applied shows as chips inside the box.
 */
export interface FacetOption {
  value: string;
  label: string;
}

export interface FacetFilter {
  id: string;
  /** Section heading in the panel and the chip's prefix. */
  label: string;
  options: FacetOption[];
  /** "" = not filtered. */
  value: string;
  onChange: (value: string) => void;
}

export interface FacetGroupBy {
  options: FacetOption[];
  /** "" = no grouping. */
  value: string;
  onChange: (value: string) => void;
}

export function SearchFacets({
  query,
  onQuery,
  onSubmit,
  placeholder,
  filters = [],
  groupBy,
  autoFocus,
  className = "",
}: {
  query: string;
  onQuery: (q: string) => void;
  /** Enter in the box. Without it, typing filters as you go. */
  onSubmit?: (q: string) => void;
  placeholder: string;
  filters?: FacetFilter[];
  groupBy?: FacetGroupBy;
  autoFocus?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const { open: popOpen, ref: popRef, toggle: popToggle } = usePopover();
  const input = useRef<HTMLInputElement>(null);

  const chips: { key: string; kind: "filter" | "group"; label: string; clear: () => void }[] = [];
  for (const f of filters) {
    if (!f.value) continue;
    const opt = f.options.find((o) => o.value === f.value);
    chips.push({ key: f.id, kind: "filter", label: opt ? opt.label : f.value, clear: () => f.onChange("") });
  }
  if (groupBy?.value) {
    const opt = groupBy.options.find((o) => o.value === groupBy.value);
    chips.push({ key: "__group", kind: "group", label: opt?.label ?? groupBy.value, clear: () => groupBy.onChange("") });
  }
  const hasPanel = filters.length > 0 || Boolean(groupBy);

  return (
    <div ref={popRef} className={`relative w-full md:max-w-[34rem] ${className}`}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.(query);
        }}
        onClick={() => input.current?.focus()}
        className="flex items-center gap-1.5 min-h-[2.375rem] rounded-full border border-border-light bg-surface-card pl-3 pr-1 focus-within:border-on-surface-variant/50 focus-within:ring-2 focus-within:ring-accent-gold/20"
      >
        <Search className="w-4 h-4 text-text-muted shrink-0" aria-hidden />
        <div className="flex flex-1 flex-wrap items-center gap-1 py-1 min-w-0">
          {chips.map((c) => (
            <span key={c.key} className="inline-flex items-center gap-1 max-w-full rounded-md bg-surface-subtle border border-border-light pl-0.5 pr-1 py-0.5 text-xs font-semibold text-on-surface">
              <span className={`inline-flex h-4 w-4 items-center justify-center rounded ${c.kind === "group" ? "bg-sky-600 text-white" : "bg-accent-gold text-rail"}`}>
                {c.kind === "group" ? <Layers className="w-2.5 h-2.5" /> : <Filter className="w-2.5 h-2.5" />}
              </span>
              <span className="truncate">{c.label}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  c.clear();
                }}
                aria-label={t("admin.kit.remove", { name: c.label })}
                className="text-text-muted hover:text-badge-discount"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <input
            ref={input}
            value={query}
            autoFocus={autoFocus}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              // Backspace in an empty box removes the last chip.
              if (e.key === "Backspace" && !query && chips.length) chips[chips.length - 1].clear();
            }}
            placeholder={chips.length ? "" : placeholder}
            aria-label={placeholder}
            className="flex-1 min-w-[8rem] bg-transparent text-sm text-on-surface placeholder:text-text-muted outline-none py-0.5"
          />
        </div>
        {query && (
          <button type="button" onClick={() => { onQuery(""); onSubmit?.(""); }} aria-label={t("admin.kit.clearSearch")} className="p-1 rounded-full text-text-muted hover:text-on-surface">
            <X className="w-4 h-4" />
          </button>
        )}
        {hasPanel && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              popToggle();
            }}
            aria-expanded={popOpen}
            aria-label={t("admin.kit.filters")}
            title={t("admin.kit.filters")}
            className={`h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-full border-l border-border-light text-on-surface-variant hover:bg-surface-subtle ${popOpen ? "bg-surface-subtle" : ""}`}
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${popOpen ? "rotate-180" : ""}`} />
          </button>
        )}
      </form>

      {popOpen && hasPanel && (
        <div className="absolute left-0 right-0 md:left-1/2 md:right-auto md:-translate-x-1/2 top-full mt-1 z-50 md:w-[36rem] max-w-[calc(100vw-2rem)] rounded-xl border border-border-light bg-surface-card shadow-xl p-3 grid gap-4 sm:grid-cols-2">
          {filters.length > 0 && (
            <div className="min-w-0">
              <PanelHead icon={<Filter className="w-3.5 h-3.5" />} tone="bg-accent-gold text-rail" label={t("admin.kit.filters")} />
              <div className="flex flex-col gap-2">
                {filters.map((f) => (
                  <div key={f.id}>
                    <p className="px-2 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">{f.label}</p>
                    {f.options.map((o) => (
                      <Option key={o.value} on={f.value === o.value} label={o.label} onClick={() => f.onChange(f.value === o.value ? "" : o.value)} />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
          {groupBy && (
            <div className="min-w-0 sm:border-l sm:border-border-light sm:pl-4">
              <PanelHead icon={<Layers className="w-3.5 h-3.5" />} tone="bg-sky-600 text-white" label={t("admin.kit.groupBy")} />
              {groupBy.options.map((o) => (
                <Option key={o.value} on={groupBy.value === o.value} label={o.label} onClick={() => groupBy.onChange(groupBy.value === o.value ? "" : o.value)} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PanelHead({ icon, tone, label }: { icon: React.ReactNode; tone: string; label: string }) {
  return (
    <p className="flex items-center gap-2 px-2 pb-2 text-sm font-bold text-on-surface">
      <span className={`inline-flex h-5 w-5 items-center justify-center rounded ${tone}`}>{icon}</span>
      {label}
    </p>
  );
}

function Option({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left hover:bg-surface-subtle ${on ? "font-semibold text-on-surface" : "text-on-surface-variant"}`}>
      <span className="w-4 shrink-0">{on && <Check className="w-4 h-4 text-gold-ink" />}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}
