"use client";

import { useEffect } from "react";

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
const pick = (v: string | undefined, d: string) => (v ?? "").trim() || d;

export function ChatWidget() {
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
