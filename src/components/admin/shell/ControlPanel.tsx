"use client";

import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ChevronRight, HelpCircle } from "lucide-react";
import { KebabMenu, type MenuEntry } from "./Menu";

/**
 * The control-panel row under the shop's top bar (Odoo style): one line with
 * [primary] Title ⋮ · search · date / pager on the right. The shell owns the row;
 * a page fills it by rendering <PageBar>, which is portalled into it.
 * Outside a shell (the online app), <PageBar> draws itself inline at the top of the page.
 */
interface Slot {
  el: HTMLElement | null;
  /** The menu name and description of the page being shown. */
  title: string;
  desc?: string;
  claim: (on: boolean) => void;
}

const SlotCtx = createContext<Slot | null>(null);
export const ControlPanelProvider = SlotCtx.Provider;

export interface Crumb {
  label: string;
  href?: string;
}

export interface PageBarProps {
  /** Replaces the menu name. */
  title?: ReactNode;
  /** Breadcrumb links above the title (a record page: Bills › R-1014). */
  crumbs?: Crumb[];
  /** The one primary button, left of the title ("New"). */
  primary?: ReactNode;
  /** ⋮ next to the title: secondary and destructive actions. */
  menu?: MenuEntry[];
  /** Middle: the search box. */
  center?: ReactNode;
  /** Right: date range, pager, view switch. */
  right?: ReactNode;
}

/** The page's own control panel. Render once per page. */
export function PageBar(props: PageBarProps) {
  const slot = useContext(SlotCtx);
  const claim = slot?.claim;
  useLayoutEffect(() => {
    if (!claim) return;
    claim(true);
    return () => claim(false);
  }, [claim]);

  if (!slot) {
    // Online app: its header already shows the title, so only the tools are drawn.
    if (!props.primary && !props.menu?.length && !props.center && !props.right) return null;
    return (
      <div className="print:hidden mb-4 flex flex-wrap items-center gap-2 sm:gap-3">
        {props.primary}
        {props.menu?.length ? <KebabMenu items={props.menu} /> : null}
        {props.center && <div className="order-last w-full md:order-none md:w-auto md:flex-1 md:max-w-xl">{props.center}</div>}
        {props.right && <div className="ml-auto flex items-center gap-2">{props.right}</div>}
      </div>
    );
  }
  if (!slot.el) return null;
  return createPortal(<BarRow {...props} fallbackTitle={slot.title} desc={slot.desc} />, slot.el);
}

/** What the shell shows when the page has no <PageBar>: just the title. */
export function DefaultBar({ title, desc }: { title: string; desc?: string }) {
  return <BarRow fallbackTitle={title} desc={desc} />;
}

function BarRow({ title, crumbs, primary, menu, center, right, fallbackTitle, desc }: PageBarProps & { fallbackTitle: string; desc?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 min-h-[3.25rem]">
      <div className="flex items-center gap-2 min-w-0">
        {primary}
        <div className="min-w-0">
          {crumbs?.length ? (
            <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs leading-tight">
              {crumbs.map((c, i) => (
                <span key={i} className="flex items-center gap-1 min-w-0">
                  {i > 0 && <ChevronRight className="w-3 h-3 text-text-muted shrink-0" />}
                  {c.href ? (
                    <Link href={c.href} className="font-semibold text-gold-ink hover:underline truncate">
                      {c.label}
                    </Link>
                  ) : (
                    <span className="text-text-muted truncate">{c.label}</span>
                  )}
                </span>
              ))}
            </nav>
          ) : null}
          <h1 className="flex items-center gap-1.5 text-base sm:text-lg font-bold text-on-surface leading-tight truncate">
            {title ?? fallbackTitle}
            {desc && !crumbs?.length && (
              <span title={desc} aria-label={desc} className="text-text-muted hover:text-on-surface cursor-help">
                <HelpCircle className="w-3.5 h-3.5" />
              </span>
            )}
          </h1>
        </div>
        {menu?.length ? <KebabMenu items={menu} /> : null}
      </div>
      {center && <div className="order-last w-full md:order-none md:w-auto md:flex-1 md:flex md:justify-center min-w-0">{center}</div>}
      {right && <div className="ml-auto flex items-center gap-2 flex-wrap justify-end">{right}</div>}
    </div>
  );
}
