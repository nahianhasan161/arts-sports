"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/i18n/client";

/**
 * A one-line horizontal row (category chips etc.) with left/right arrows that show
 * only when there is more to see. A mouse wheel scrolls it sideways too, so a
 * desktop user without a trackpad can still reach the last items.
 */
export const ScrollRow = forwardRef<HTMLDivElement, { children: ReactNode; className?: string }>(function ScrollRow(
  { children, className = "" },
  ref
) {
  const { t } = useT();
  const box = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => box.current as HTMLDivElement);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Children come and go (lazy-loaded categories), so watch them as well.
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true });
    // Vertical wheel → sideways scroll, only while the row can still move that way.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      mo.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, [measure]);

  const go = (dir: -1 | 1) => {
    const el = box.current;
    if (el) el.scrollBy({ left: dir * Math.max(200, el.clientWidth * 0.8), behavior: "smooth" });
  };

  const arrow = "absolute top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-surface-card border border-border-light shadow-md text-on-surface flex items-center justify-center hover:bg-surface-subtle";

  return (
    <div className="relative">
      <div ref={box} onScroll={measure} className={`flex flex-nowrap gap-2 overflow-x-auto no-scrollbar snap-x pb-1 ${className}`}>
        {children}
      </div>
      {edges.left && (
        <button type="button" onClick={() => go(-1)} aria-label={t("shop.common.scrollLeft")} className={`${arrow} left-1`}>
          <ChevronLeft className="w-5 h-5" />
        </button>
      )}
      {edges.right && (
        <button type="button" onClick={() => go(1)} aria-label={t("shop.common.scrollRight")} className={`${arrow} right-1`}>
          <ChevronRight className="w-5 h-5" />
        </button>
      )}
    </div>
  );
});
