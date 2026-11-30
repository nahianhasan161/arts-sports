"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { MoreVertical } from "lucide-react";
import { useT } from "@/i18n/client";

/** Open/close state for a small floating panel: closes on an outside click or Escape. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return { open, setOpen, ref, toggle: () => setOpen((o) => !o), close: () => setOpen(false) };
}

export type MenuEntry =
  | { divider: true }
  | {
      divider?: false;
      label: string;
      icon?: React.ComponentType<{ className?: string }>;
      onClick?: () => void;
      href?: string;
      /** Opens in a new tab. */
      external?: boolean;
      /** Red text: deletes, closes, cancels. */
      danger?: boolean;
      disabled?: boolean;
    };

const itemCls = (danger?: boolean) =>
  `w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-left disabled:opacity-40 disabled:pointer-events-none ${
    danger ? "text-badge-discount hover:bg-badge-discount/10" : "text-on-surface hover:bg-surface-subtle"
  }`;

/** A list of actions in a floating panel. */
export function MenuList({ items, onPick }: { items: MenuEntry[]; onPick?: () => void }) {
  return (
    <div role="menu" className="p-1">
      {items.map((it, i) => {
        if (it.divider) return <div key={i} className="my-1 border-t border-border-light" />;
        const Icon = it.icon;
        const body = (
          <>
            {Icon && <Icon className="w-4 h-4 shrink-0" />}
            <span className="truncate">{it.label}</span>
          </>
        );
        if (it.href)
          return (
            <Link key={i} role="menuitem" href={it.href} target={it.external ? "_blank" : undefined} rel={it.external ? "noreferrer" : undefined} onClick={onPick} className={itemCls(it.danger)}>
              {body}
            </Link>
          );
        return (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => {
              onPick?.();
              it.onClick?.();
            }}
            className={itemCls(it.danger)}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}

/** A button that opens a floating panel below it. */
export function Dropdown({
  trigger,
  children,
  align = "left",
  className = "",
  panelClassName = "min-w-[13rem]",
  label,
}: {
  trigger: (p: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  className?: string;
  panelClassName?: string;
  label?: string;
}) {
  const { open: popOpen, ref: popRef, toggle: popToggle, close: popClose } = usePopover();
  return (
    <div ref={popRef} className={`relative ${className}`}>
      {trigger({ open: popOpen, toggle: popToggle })}
      {popOpen && (
        <div aria-label={label} className={`absolute top-full mt-1 z-50 rounded-xl border border-border-light bg-surface-card shadow-xl ${align === "right" ? "right-0" : "left-0"} ${panelClassName}`}>
          {children(popClose)}
        </div>
      )}
    </div>
  );
}

/** ⋮ next to a title: the page's secondary actions. */
export function KebabMenu({ items, align = "left" }: { items: MenuEntry[]; align?: "left" | "right" }) {
  const { t } = useT();
  return (
    <Dropdown
      align={align}
      label={t("admin.kit.actions")}
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={t("admin.kit.actions")}
          title={t("admin.kit.actions")}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-subtle ${open ? "bg-surface-subtle" : ""}`}
        >
          <MoreVertical className="w-4 h-4" />
        </button>
      )}
    >
      {(close) => <MenuList items={items} onPick={close} />}
    </Dropdown>
  );
}
