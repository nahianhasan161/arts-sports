"use client";

import { useEffect } from "react";
import { trackEvent } from "@/lib/tracking/events";

const METHODS: [RegExp, string][] = [
  [/^tel:/i, "phone"],
  // With a number: our own chat. Without one it is a "share with a friend" link.
  [/^https:\/\/(wa\.me\/\d|(api|web)\.whatsapp\.com\/send\/?\?.*phone=)/i, "whatsapp"],
  [/^https:\/\/(m\.me|(www\.)?messenger\.com\/t)\//i, "messenger"],
];

/**
 * Counts a tap on any call, WhatsApp or Messenger link as "Contact": many
 * shoppers order by phone or chat, and the ads could not see them. One
 * listener for the whole site, once a minute per way of contact.
 */
export function ContactTracker() {
  useEffect(() => {
    const last: Record<string, number> = {};
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      const href = link?.getAttribute("href") ?? "";
      const method = METHODS.find(([re]) => re.test(href))?.[1];
      if (!method || window.location.pathname.startsWith("/admin")) return;
      const now = Date.now();
      if (now - (last[method] ?? 0) < 60_000) return;
      last[method] = now;
      trackEvent("Contact", { value: 0, items: [], contentName: method, method });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
