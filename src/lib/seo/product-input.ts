import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Product } from "@/types";
import type { SeoContext } from "./product-seo";

/** A product plus the names the AI writers need (brand, category), for the admin SEO / describe APIs. */
export async function loadSeoInput(db: SupabaseClient, productId: string): Promise<{ product: Product; ctx: SeoContext } | null> {
  const { data: product, error } = await db.from("products").select("*").eq("id", productId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!product) return null;
  const p = product as Product;
  const [{ data: terms }, { data: cat }] = await Promise.all([
    db.from("product_terms").select("catalog_terms!inner(type, name_en)").eq("product_id", productId),
    p.category_id
      ? db.from("categories").select("name, name_bn").eq("id", p.category_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const brand = (terms ?? [])
    .map((r) => (r as unknown as { catalog_terms: { type: string; name_en: string } }).catalog_terms)
    .find((t) => t?.type === "brand")?.name_en;
  const category = cat as { name?: string; name_bn?: string | null } | null;
  return {
    product: p,
    ctx: {
      brand: brand ?? null,
      category: category?.name ?? p.category ?? null,
      categoryBn: category?.name_bn ?? null,
      subCategory: p.sub_category ?? null,
    },
  };
}
