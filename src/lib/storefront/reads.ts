import { getPublicSupabase } from "@/lib/supabase/public";
import { searchProductIds } from "@/lib/services/search";
import { thumbUrl } from "@/lib/media/thumb";
import { resolveSizes } from "@/lib/sizes/chart";
import {
  DEFAULT_SIZE_REGION,
  type ResolvedSizeChart,
  type SizeLabel,
  type SizeMeasurement,
  type SizeRegion,
  type SizeRegionCode,
} from "@/types";

/**
 * Public storefront reads that run in the shopper's browser, straight against
 * Supabase with the public key (RLS as anon).
 *
 * Why: on the Workers Free plan any request that reaches the Next.js Worker
 * costs 10-14 ms CPU even for a tiny JSON answer (measured 2026-12-04), over
 * the 10 ms limit. Reads done here never touch the Worker. The old
 * /api/... routes call the same functions, so both answer alike.
 */

export interface ProofBadge {
  bestseller: boolean;
  new: boolean;
}

/** "Bestseller" / "New" flags; products under the thresholds are absent. */
export async function proofBadges(ids: string[]): Promise<Record<string, ProofBadge>> {
  const db = getPublicSupabase();
  const list = ids.filter(Boolean).slice(0, 60);
  const out: Record<string, ProofBadge> = {};
  if (!db || list.length === 0) return out;
  const { data, error } = await db.rpc("product_badges_bulk", { p_product_ids: list });
  if (error) return out;
  for (const r of (data ?? []) as { product_id: string; is_bestseller: boolean; is_new: boolean }[]) {
    if (r.is_bestseller || r.is_new) out[r.product_id] = { bestseller: r.is_bestseller, new: r.is_new };
  }
  return out;
}

export interface LiveBadge {
  badge_label: string;
  badge_type: string;
  discount_percent: number;
  base_price: number;
  final_price: number;
  promotion_id: string;
  promotion_name: string;
}

/** The running promotion's badge and price per product; no promotion = absent. */
export async function liveBadges(ids: string[]): Promise<Record<string, LiveBadge>> {
  const db = getPublicSupabase();
  const list = ids.filter(Boolean).slice(0, 200);
  const out: Record<string, LiveBadge> = {};
  if (!db || list.length === 0) return out;
  const { data, error } = await db.rpc("get_effective_badges", { p_product_ids: list });
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    const r = row as Record<string, unknown>;
    out[String(r.product_id)] = {
      badge_label: r.badge_label as string,
      badge_type: r.badge_type as string,
      discount_percent: r.discount_percent as number,
      base_price: Number(r.base_price),
      final_price: Number(r.final_price),
      promotion_id: r.promotion_id as string,
      promotion_name: r.promotion_name as string,
    };
  }
  return out;
}

export interface SuggestItem {
  slug: string;
  title: string;
  title_bn: string | null;
  price: number;
  regular_price: number | null;
  image: string | null;
  full: string | null;
}

/** What the header search shows while a shopper types. */
export async function suggestProducts(raw: string): Promise<{ items: SuggestItem[]; total: number }> {
  const q = raw.trim();
  const db = getPublicSupabase();
  if (!db || q.length < 2) return { items: [], total: 0 };
  const ids = await searchProductIds(q);
  const top = ids.slice(0, 6);
  if (top.length === 0) return { items: [], total: 0 };
  const { data } = await db.from("products").select("id, slug, title, title_bn, price, regular_price, images").in("id", top);
  const byId = new Map((data ?? []).map((p) => [p.id as string, p]));
  const items = top
    .map((id) => byId.get(id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({
      slug: p.slug as string,
      title: p.title as string,
      title_bn: (p.title_bn as string | null) ?? null,
      price: Number(p.price),
      regular_price: p.regular_price ? Number(p.regular_price) : null,
      image: thumbUrl(Array.isArray(p.images) ? (p.images[0] as string) : null) || null,
      // Older uploads have no thumbnail; the list falls back to this.
      full: Array.isArray(p.images) ? ((p.images[0] as string) ?? null) : null,
    }));
  return { items, total: ids.length };
}

const REGIONS: SizeRegionCode[] = ["GLOBAL", "BD", "US"];

/** The public regional size chart for the size guide. */
export async function sizeChart(opts: {
  region?: string | null;
  categoryId?: string | null;
  subCategoryId?: string | null;
  type?: string | null;
}): Promise<ResolvedSizeChart> {
  const db = getPublicSupabase();
  if (!db) throw new Error("Service not configured");
  const region: SizeRegionCode = opts.region && (REGIONS as string[]).includes(opts.region) ? (opts.region as SizeRegionCode) : DEFAULT_SIZE_REGION;
  const [regionsRes, sizesRes] = await Promise.all([
    db.from("size_regions").select("*").order("display_order", { ascending: true }),
    db.from("sizes").select("*").eq("is_active", true).order("sort_key", { ascending: true }).order("display_order", { ascending: true }),
  ]);
  if (regionsRes.error) throw new Error(regionsRes.error.message);
  if (sizesRes.error) throw new Error(sizesRes.error.message);
  const regions = (regionsRes.data ?? []) as SizeRegion[];
  let sizes = (sizesRes.data ?? []) as SizeLabel[];
  if (opts.type) sizes = sizes.filter((s) => s.type === opts.type);

  let measurements: SizeMeasurement[] = [];
  if (sizes.length > 0) {
    // Only rows for the requested region or the GLOBAL fallback are useful.
    const { data, error } = await db
      .from("size_measurements")
      .select("*")
      .in("size_id", sizes.map((s) => s.id))
      .in("region_code", [region, "GLOBAL"])
      .order("display_order", { ascending: true });
    if (error) throw new Error(error.message);
    measurements = (data ?? []) as SizeMeasurement[];
  }

  const resolved = resolveSizes({
    region,
    subCategoryId: opts.subCategoryId ?? null,
    categoryId: opts.categoryId ?? null,
    sizes,
    measurements,
    regions,
  });
  const meta = regions.find((r) => r.code === region);
  return {
    region: meta ?? { code: region, name: region, unit: "cm", label_style: "letter", display_order: 0 },
    sizes: resolved,
  };
}
