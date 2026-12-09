import { ok, fail } from "./api";

/** Small helpers shared by the WebMCP tool files. */

export const SITE_NOTE = "Arts Sports, a sports-wear shop in Bangladesh. Prices are in Bangladeshi taka (BDT, ৳).";

export const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
export const bool = (v: unknown) => v === true || v === "true";
export const url = (path: string) => `${location.origin}${path}`;
export const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "/products/abc", a full product link or a bare slug → the slug. */
export function slugOf(raw: string): string {
  const s = raw.trim();
  const m = s.match(/\/products\/([^/?#]+)/);
  return decodeURIComponent(m ? m[1] : s).toLowerCase();
}

export async function guarded(run: () => Promise<ReturnType<typeof ok>>) {
  try {
    return await run();
  } catch (err) {
    console.warn("[webmcp]", err);
    return fail("Something went wrong while looking that up. Please try again in a moment.");
  }
}
