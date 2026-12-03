import { getPublicSupabase } from "@/lib/supabase/public";
import { listDesigns, loadDesignCategories } from "./designs-server";
import type { DesignCategoryRow, DesignRow } from "./designs";

/**
 * Published designs for the custom-jersey form, read in the shopper's browser
 * straight from Supabase (RLS as anon: published designs, active categories).
 * Same answer as GET /api/custom-jersey/designs, without a Worker request
 * (Workers Free, 10 ms CPU limit; see workers/guard/).
 */
export async function browseDesigns(opts: {
  category?: string | null;
  q?: string | null;
  ids?: string[];
  offset?: number;
  limit?: number;
}): Promise<{ designs: DesignRow[]; has_more: boolean; categories?: DesignCategoryRow[] }> {
  const db = getPublicSupabase();
  if (!db) return { designs: [], has_more: false, categories: [] };
  const ids = (opts.ids ?? []).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 10);
  const offset = Math.max(0, opts.offset ?? 0);
  const [page, categories] = await Promise.all([
    listDesigns(db, { category: opts.category, q: opts.q, ids, offset, limit: Math.min(60, opts.limit || 40) }),
    offset === 0 && !ids.length ? loadDesignCategories(db) : Promise.resolve(undefined),
  ]);
  if (page.error) throw new Error("Could not load designs");
  return { designs: page.designs, has_more: page.has_more, ...(categories ? { categories } : {}) };
}
