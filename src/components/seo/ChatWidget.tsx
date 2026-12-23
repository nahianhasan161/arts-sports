"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Social Sathi AI chat bubble (storefront only; not under /admin or /preview/).
 * Values can be changed with NEXT_PUBLIC_CHAT_WIDGET_{SRC,KEY,API,ANON};
 * set NEXT_PUBLIC_CHAT_WIDGET_KEY="off" to turn it off. All are public values.
 * Injected from an effect (not <Script>): React 19 warns about inline script tags.
 */
const DEFAULTS = {
  src: "https://social-sathi-ai.arts-sports.workers.dev/widget.js",
  key: "w_24c851c4546f4dbfb2c5d78c52006c55",
  api: "https://yddtsrcvoemysmuwgqus.supabase.co/functions/v1",
  anon: "sb_publishable_YlCxnOwptRWtpbtnztZ9qA_3GY0GMrg",
};

/**
 * The bubble and its question tips sit at the bottom right, right on top of the
 * "Send request" bar phones get on /custom-jersey. There they move up above the
 * bar. The open chat panel stays where it is: raised, it would leave the screen.
 */
const LIFT = `@media (max-width:1023px){:host([data-lift]) .panel:not(.open)~.btn{top:-136px}:host([data-lift]) .tips{bottom:206px}}`;
/** The widget's own element: the last body child with a shadow root holding its tips. */
const findHost = () => [...document.body.children].find((el) => el.shadowRoot?.querySelector(".tips")) as HTMLElement | undefined;

const pick = (v: string | undefined, d: string) => (v ?? "").trim() || d;

export function ChatWidget() {
  const lift = usePathname() === "/custom-jersey";
  useEffect(() => {
    const apply = () => {
      const host = findHost();
      const root = host?.shadowRoot;
      if (!host || !root) return false;
      if (!root.getElementById("lift")) root.appendChild(Object.assign(document.createElement("style"), { id: "lift", textContent: LIFT }));
      host.toggleAttribute("data-lift", lift);
      return true;
    };
    if (apply()) return;
    // The widget loads when the page is idle: wait for its element.
    const seen = new MutationObserver(() => apply() && seen.disconnect());
    seen.observe(document.body, { childList: true });
    return () => seen.disconnect();
  }, [lift]);
  useEffect(() => {
    const key = pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_KEY, DEFAULTS.key);
    if (key === "off") return;
    const p = location.pathname;
    if (p.startsWith("/admin") || p.startsWith("/preview/")) return;
    if (document.getElementById("chat-widget")) return;
    const load = () => {
      const s = document.createElement("script");
      s.id = "chat-widget";
      s.src = pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_SRC, DEFAULTS.src);
      s.async = true;
      s.setAttribute("data-key", key);
      s.setAttribute("data-api", pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_API, DEFAULTS.api));
      s.setAttribute("data-anon", pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_ANON, DEFAULTS.anon));
      document.body.appendChild(s);
    };
    // Same as lazyOnload: wait until the page is idle.
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(load);
    else setTimeout(load, 1500);
  }, []);
  return null;
}
