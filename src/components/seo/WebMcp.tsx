"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useStoreContact } from "@/components/contact/StoreContact";
import { getModelContext, registerTools } from "@/lib/webmcp/api";

/**
 * Offers the storefront's tools (lib/webmcp/) to the browser's built-in AI
 * assistant through WebMCP: product search and details, delivery fee, custom
 * jersey estimate, order tracking, shop info, the cart, and filling the
 * checkout form (the shopper still presses "Place order").
 *
 * Does nothing in browsers without WebMCP (all but a recent Chrome with it on),
 * and the tools' code is only downloaded when the browser has it. Not under
 * /admin or /preview/. NEXT_PUBLIC_WEBMCP="off" turns it off.
 */
export function WebMcp() {
  const pathname = usePathname();
  const contact = useStoreContact();
  const router = useRouter();
  const off = process.env.NEXT_PUBLIC_WEBMCP === "off" || pathname.startsWith("/admin") || pathname.startsWith("/preview/");

  useEffect(() => {
    if (off) return;
    const mc = getModelContext();
    if (!mc) return;
    let undo: (() => void) | null = null;
    let cancelled = false;
    import("@/lib/webmcp/tools")
      .then(({ storefrontTools }) => {
        if (!cancelled) undo = registerTools(mc, storefrontTools({ contact, navigate: (path) => router.push(path) }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      undo?.();
    };
  }, [off, contact, router]);

  return null;
}
