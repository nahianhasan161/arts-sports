"use client";

import { usePathname } from "next/navigation";

/**
 * The id at the end of the address (/admin/online/orders/<id>), for admin pages
 * with an id in their address.
 *
 * Why not the page's `params`: admin pages are saved as files at deploy and the
 * guard Worker serves them (scripts/static-snapshot.mjs), so the Next.js Worker
 * and its CPU limit are not used. Every order, bill or supplier shares one
 * saved shell, rendered for the placeholder id "__shell__", so `params` would
 * say "__shell__". The address bar holds the real id (usePathname() reads it,
 * also on a normal client-side navigation).
 */
export function useAddressId(): string {
  const pathname = usePathname() ?? "";
  const last = pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}
