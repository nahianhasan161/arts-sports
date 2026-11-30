"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Receipt, Search, Users } from "lucide-react";
import { useT } from "@/i18n/client";
import { normalizeBdPhone } from "@/lib/phone";
import type { NavItem } from "@/components/admin/nav";
import { OFFLINE } from "@/components/admin/nav";

/**
 * Ctrl/⌘+K: type to jump to any page, open a bill by its number, or find a
 * customer's bills by mobile number.
 */
interface Hit {
  key: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hint?: string;
  href: string;
}

/** Loose match: every typed word appears somewhere in the text. */
function score(text: string, q: string) {
  const hay = text.toLowerCase();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.every((w) => hay.includes(w))) return -1;
  return hay.startsWith(words[0]) ? 2 : 1;
}

export function useCommandPaletteKey(onOpen: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpen]);
}

export function CommandPalette({ open, onClose, items, onlineItems = [] }: { open: boolean; onClose: () => void; items: NavItem[]; onlineItems?: NavItem[] }) {
  const { t } = useT();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  const hits = useMemo<Hit[]>(() => {
    const term = q.trim();
    const out: Hit[] = [];
    const bill = term.match(/^r-?\s*(\d{1,9})$/i);
    if (bill) out.push({ key: "bill", icon: Receipt, label: t("admin.palette.openBill", { no: `R-${bill[1]}` }), href: `${OFFLINE}/orders/R-${bill[1]}` });
    const phone = normalizeBdPhone(term);
    if (phone) {
      out.push({ key: "bills-phone", icon: Receipt, label: t("admin.palette.billsFor", { q: phone }), href: `${OFFLINE}/orders?q=${phone}&from=all` });
      out.push({ key: "customer", icon: Users, label: t("admin.palette.customer", { q: phone }), href: `${OFFLINE}/customers?q=${phone}` });
    }
    const pages = [
      ...items.map((i) => ({ i, where: "" })),
      ...onlineItems.filter((o) => !items.some((i) => i.id === o.id)).map((i) => ({ i, where: t("admin.shell.online") })),
    ]
      .map(({ i, where }) => {
        const name = t(`admin.nav.${i.id}.name`);
        const desc = t(`admin.nav.${i.id}.desc`);
        return { i, where, name, desc, s: term ? Math.max(score(name, term) * 2, score(`${name} ${desc}`, term)) : 1 };
      })
      .filter((p) => p.s > 0)
      .sort((a, b) => b.s - a.s);
    for (const p of pages) out.push({ key: p.i.href, icon: p.i.icon, label: p.name, hint: p.where || p.desc, href: p.i.href });
    if (term && !bill && !phone) out.push({ key: "bills-q", icon: Search, label: t("admin.palette.searchBills", { q: term }), href: `${OFFLINE}/orders?q=${encodeURIComponent(term)}&from=all` });
    return out.slice(0, 40);
  }, [q, items, onlineItems, t]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      setQ("");
      setAt(0);
    }, 0);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  if (!open) return null;
  const go = (h: Hit | undefined) => {
    if (!h) return;
    onClose();
    router.push(h.href);
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/40 flex items-start justify-center p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal aria-label={t("admin.palette.title")} className="w-full max-w-xl rounded-xl border border-border-light bg-surface-card shadow-2xl overflow-hidden" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 border-b border-border-light">
          <Search className="w-4 h-4 text-text-muted" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt((i) => Math.min(hits.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(hits[at]);
              }
            }}
            placeholder={t("admin.palette.placeholder")}
            className="flex-1 h-12 bg-transparent text-sm text-on-surface placeholder:text-text-muted outline-none"
          />
          <kbd className="text-[10px] font-semibold text-text-muted border border-border-light rounded px-1.5 py-0.5">Esc</kbd>
        </div>
        <ul ref={list} className="max-h-[50vh] overflow-y-auto p-1">
          {hits.length === 0 && <li className="px-3 py-6 text-center text-sm text-text-muted">{t("admin.palette.none")}</li>}
          {hits.map((h, i) => (
            <li key={h.key} data-i={i}>
              <button
                type="button"
                onMouseEnter={() => setAt(i)}
                onClick={() => go(h)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left ${i === at ? "bg-surface-subtle" : ""}`}
              >
                <h.icon className="w-4 h-4 shrink-0 text-text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-on-surface truncate">{h.label}</span>
                  {h.hint && <span className="block text-xs text-text-muted truncate">{h.hint}</span>}
                </span>
                {i === at && <CornerDownLeft className="w-3.5 h-3.5 text-text-muted" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
