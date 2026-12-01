"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * A thin gold bar along the top of the screen while the next page loads.
 *
 * Without it a click on a slow page looked like nothing happened: the old page
 * stays on screen until the server answers, so people clicked again or left.
 * It starts on any click on a link to another page of this site (storefront
 * and admin), and ends when the address changes. Quick pages (under
 * SHOW_AFTER) never show it, so it does not flash.
 *
 * Code that navigates with router.push/replace can call startNavProgress().
 */

const START_EVENT = "nav-progress:start";
/** Below this the page arrived fast enough that no bar is needed. */
const SHOW_AFTER = 120;
/** Give up after this long (a link that never navigated, a failed load). */
const MAX_WAIT = 10_000;

export function startNavProgress() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(START_EVENT));
}

/** True when this click opens another page of the site in this tab. */
function opensPage(e: MouseEvent): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = (e.target as Element | null)?.closest?.("a");
  if (!a || !a.href || a.hasAttribute("download")) return false;
  if (a.target && a.target !== "_self") return false;
  let url: URL;
  try {
    url = new URL(a.href, window.location.href);
  } catch {
    return false;
  }
  if (url.origin !== window.location.origin) return false;
  // The same page, or a #section on it.
  return url.pathname !== window.location.pathname || url.search !== window.location.search;
}

export function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  // 0 = hidden.
  const [width, setWidth] = useState(0);
  const [done, setDone] = useState(false);
  const finishRef = useRef<() => void>(() => {});

  useEffect(() => {
    let running = false;
    let shown = false;
    let w = 0;
    let showTimer = 0;
    let trickle = 0;
    let safety = 0;
    let hideTimer = 0;
    const stop = () => {
      window.clearTimeout(showTimer);
      window.clearInterval(trickle);
      window.clearTimeout(safety);
      window.clearTimeout(hideTimer);
    };

    const finish = () => {
      if (!running) return;
      running = false;
      stop();
      if (!shown) return;
      setDone(true);
      setWidth(100);
      hideTimer = window.setTimeout(() => {
        setWidth(0);
        setDone(false);
      }, 450);
    };

    const start = () => {
      stop();
      running = true;
      shown = false;
      w = 0;
      setDone(false);
      setWidth(0);
      showTimer = window.setTimeout(() => {
        shown = true;
        w = 18;
        setWidth(w);
      }, SHOW_AFTER);
      // Creeps towards 90% and never reaches it until the page is here.
      trickle = window.setInterval(() => {
        if (!shown) return;
        w += (90 - w) * 0.07;
        setWidth(w);
      }, 250);
      safety = window.setTimeout(finish, MAX_WAIT);
    };

    finishRef.current = finish;
    const onClick = (e: MouseEvent) => {
      if (opensPage(e)) start();
    };
    // Bubble phase on window: runs after the click handlers inside the page,
    // so a button that stopped the click (quick add on a card) never starts it.
    window.addEventListener("click", onClick);
    window.addEventListener(START_EVENT, start);
    return () => {
      stop();
      window.removeEventListener("click", onClick);
      window.removeEventListener(START_EVENT, start);
    };
  }, []);

  // A new address means the next page is on screen.
  useEffect(() => {
    finishRef.current();
  }, [pathname, search]);

  if (width === 0) return null;
  return <div aria-hidden className="nav-progress" data-done={done || undefined} style={{ width: `${width}%` }} />;
}
