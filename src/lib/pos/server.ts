import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { POINTS_NOT_SET_UP, explainPointsError, pointsNotSetUp } from "@/lib/loyalty";

/**
 * Shared by the POS, stock and customer API routes (Phase 4).
 * Everything here runs with the service client, after the route has
 * checked the staff permission.
 */

export const POS_METHODS = ["cash", "card", "bkash", "nagad", "other"] as const;
export type PosMethod = (typeof POS_METHODS)[number];

const MESSAGES: Record<string, string> = {
  empty_sale: "Add at least one item",
  session_not_open: "Open the register first (count the cash drawer)",
  invalid_phone: "That mobile number is not valid (01XXXXXXXXX)",
  invalid_quantity: "A quantity is not valid",
  invalid_cost: "A buying price is not valid",
  invalid_payment_method: "Choose how it was paid",
  overpaid_without_cash: "Card or mobile payments cannot be more than the bill",
  coupon_not_found: "No coupon with that code",
  coupon_inactive: "That coupon is turned off",
  coupon_not_started: "That coupon has not started yet",
  coupon_expired: "That coupon has expired",
  coupon_login_required: "That coupon is only for signed-in customers on the website",
  coupon_wrong_group: "That coupon is for a customer group on the website",
  coupon_used_up: "That coupon has been used up",
  coupon_user_limit_reached: "That coupon has been used up",
  sale_not_found: "Sale not found",
  invalid_return_quantity: "More is being returned than was bought",
  invalid_refund_amount: "The amount to give back cannot be more than the items' full value",
  no_items: "Choose at least one item",
  due_needs_customer: "Add the customer's name or mobile first: the due is kept under it",
  nothing_due: "Nothing is due on this bill any more. Reload the page.",
  showroom_not_found: "No shop is set up. Add a showroom first.",
  invalid_reason: "Choose a reason",
  invalid_transfer: "Choose two different places and a quantity",
  invalid_amount: "Enter the amount",
  supplier_not_found: "Choose a supplier",
  supply_not_open: "This was already received or taken off the list. Reload the page.",
  purchase_not_found: "That purchase is not from this supplier",
  drawer_cash_only: "Only cash can come out of the cash drawer",
  discount_over_total: "The discount is more than the purchase total",
  reason_required: "Write why you are changing it",
  payment_not_found: "Payment not found",
  payment_already_void: "That payment was already undone",
};

export const PREORDER_NOT_SET_UP = "Pre-orders are not set up yet: the migration 20261224100000_pos_preorder.sql has not been applied.";
export const DUE_NOT_SET_UP = "Due and collect-later bills are not set up yet: the migration 20261223100000_pos_due_pickup.sql has not been applied.";

/** Turns a database error into a line a cashier can act on. */
export function explainPosError(message: string): string {
  if (/stock_receipt_items_variant_id_fkey/.test(message)) {
    return "An item in this purchase was not found. For products without sizes/colours, the migration 20261125100000_purchase_plain_products.sql must be applied.";
  }
  if (/does not exist|schema cache|Could not find/i.test(message) && /supplier_purchase_edit|supplier_payment_void|stock_receipt_edits|voided_at|void_reason|audit_log.*reason/.test(message)) {
    return "Corrections are not set up yet: the migration 20261117130000_audit_actor_and_corrections.sql has not been applied.";
  }
  if (/does not exist|schema cache|Could not find/i.test(message) && /supplier_(purchase|pay|payments|balances)|receipt_no|opening_due|contact_person|payment_info|alt_phone|extra_cost|invoice_date/.test(message)) {
    return "Supplier purchases are not set up yet: the migration 20261117120000_supplier_purchases.sql has not been applied.";
  }
  if (/does not exist|schema cache|Could not find/i.test(message) && /order_supply|supplier_stock_open|online_stock|stock_sheet/.test(message)) {
    return "Selling supplier stock is not set up yet: the migration 20261210100000_supplier_stock_online.sql has not been applied.";
  }
  if (/does not exist|schema cache|Could not find/i.test(message) && /due_amount|pickup_status|due_cancelled|pos_sale_collect/.test(message)) {
    return DUE_NOT_SET_UP;
  }
  if (/does not exist|schema cache|Could not find/i.test(message) && /stock_lot|stock_unit|track_units|_lots\b|lots|unit_ids/.test(message)) {
    return "Lot tracking is not set up yet: the migration 20261129100000_stock_lots_units.sql has not been applied.";
  }
  if (/does not exist|schema cache|Could not find/i.test(message) && /pos_|supplier|stock_apply|stock_receipt|inventory_(receive|adjust|transfer)|customer_stats|low_stock|cost_price|marketing_opt_out/.test(message)) {
    return "The shop system is not set up yet: the Phase 4 migration (20261114100000_pos_stock_crm.sql) has not been applied.";
  }
  if (pointsNotSetUp(message)) return POINTS_NOT_SET_UP;
  const points = explainPointsError(message);
  if (points) return points;
  const [code, detail] = message.split(":");
  if (code === "insufficient_stock") return `Not enough stock: ${detail ?? ""}. Count it in Stock, then sell.`.replace(": .", ".");
  if (code === "unit_scan_required") return `Scan the label of every piece of ${detail ?? "this item"} (it is tracked piece by piece).`;
  if (code === "payment_short") return `Payment is ৳${detail} short`;
  if (code === "discount_over_limit") return `The discount is over your ${detail}% limit. Ask a manager.`;
  if (code === "variant_required") return `Choose a size/colour for ${detail}`;
  if (code === "variant_not_found" || code === "product_not_found") return `Product not found: ${detail ?? ""}`;
  return MESSAGES[code.trim()] ?? message;
}

export interface Showroom {
  id: string;
  name: string;
}

export async function listShowrooms(db: SupabaseClient): Promise<Showroom[]> {
  const { data, error } = await db.from("showrooms").select("id, name").eq("is_active", true).order("fulfillment_priority");
  if (error) throw new Error(explainPosError(error.message));
  return (data ?? []) as Showroom[];
}

export interface VariantRow {
  variant_id: string;
  product_id: string;
  title: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  image: string | null;
  /** Product page slug (the QR on barcode labels links to it). */
  slug: string | null;
  /** Total the editor and the site show. */
  stock: number;
  cost_price: number | null;
  low_stock_threshold: number | null;
  is_active: boolean;
}

interface RawVariant {
  id: string;
  product_id: string;
  color_id: string | null;
  size_id: string | null;
  sku: string | null;
  barcode: string | null;
  stock: number;
  cost_price: number | null;
  low_stock_threshold: number | null;
  is_active: boolean;
}

const VARIANT_COLUMNS = "id, product_id, color_id, size_id, sku, barcode, stock, cost_price, low_stock_threshold, is_active";

/** Variants with their product title and a "Red / M" label. */
export async function loadVariants(
  db: SupabaseClient,
  by: { productIds: string[] } | { variantIds: string[] } | { code: string },
  /**
   * The product rows (id, title, images), when the caller is fetching them
   * anyway. Passing them skips a second products query and lets the variant,
   * colour and size reads run alongside the caller's.
   */
  knownProducts?: PromiseLike<{ id: string; title: string; images: unknown; slug?: string | null }[]>
): Promise<VariantRow[]> {
  let query = db.from("product_variants").select(VARIANT_COLUMNS).limit(2000);
  if ("productIds" in by) {
    if (!by.productIds.length) return [];
    query = query.in("product_id", by.productIds);
  } else if ("variantIds" in by) {
    if (!by.variantIds.length) return [];
    query = query.in("id", by.variantIds);
  } else {
    const safe = by.code.replace(/[,()"\\]/g, "");
    if (!safe) return [];
    query = query.or(`barcode.eq."${safe}",sku.eq."${safe}"`);
  }
  const [{ data, error }, colors, sizes, known] = await Promise.all([
    query,
    db.from("colors").select("id, name"),
    db.from("sizes").select("id, name"),
    knownProducts ?? null,
  ]);
  if (error) throw new Error(explainPosError(error.message));
  const variants = (data ?? []) as RawVariant[];
  if (!variants.length) return [];

  let productRows = known;
  if (!productRows) {
    const productIds = [...new Set(variants.map((v) => v.product_id))];
    const { data: rows } = await db.from("products").select("id, title, images, slug").in("id", productIds);
    productRows = (rows ?? []) as { id: string; title: string; images: unknown; slug: string | null }[];
  }
  const product = new Map(productRows.map((p) => [p.id, p]));
  const color = new Map((colors.data ?? []).map((c) => [c.id as string, c.name as string]));
  const size = new Map((sizes.data ?? []).map((s) => [s.id as string, s.name as string]));

  return variants.map((v) => {
    const p = product.get(v.product_id);
    const images = Array.isArray(p?.images) ? (p?.images as unknown[]) : [];
    return {
      variant_id: v.id,
      product_id: v.product_id,
      title: p?.title ?? "Product",
      label: [v.color_id ? color.get(v.color_id) : null, v.size_id ? size.get(v.size_id) : null].filter(Boolean).join(" / "),
      sku: v.sku,
      barcode: v.barcode,
      image: typeof images[0] === "string" ? (images[0] as string) : null,
      slug: p?.slug ?? null,
      stock: Number(v.stock) || 0,
      cost_price: v.cost_price === null ? null : Number(v.cost_price),
      low_stock_threshold: v.low_stock_threshold,
      is_active: v.is_active,
    };
  });
}

/** What each variant has on the shelf at one place, less what online orders hold. */
export async function shelfStock(db: SupabaseClient, showroomId: string, variantIds: string[]): Promise<Map<string, { quantity: number; reserved: number }>> {
  const out = new Map<string, { quantity: number; reserved: number }>();
  if (!variantIds.length) return out;
  const { data, error } = await db.from("product_stock").select("variant_id, quantity, reserved_quantity").eq("showroom_id", showroomId).in("variant_id", variantIds);
  if (error) throw new Error(explainPosError(error.message));
  for (const r of data ?? []) out.set(r.variant_id, { quantity: Number(r.quantity) || 0, reserved: Number(r.reserved_quantity) || 0 });
  return out;
}

/** Buying price on the product itself: used where the variant has none (same rule as pos_create_sale). */
export async function productCosts(db: SupabaseClient, productIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!productIds.length) return out;
  const { data, error } = await db.from("products").select("id, cost_price").in("id", productIds).not("cost_price", "is", null);
  if (error) throw new Error(explainPosError(error.message));
  for (const p of data ?? []) out.set(p.id as string, Number(p.cost_price));
  return out;
}

export async function effectivePrices(db: SupabaseClient, productIds: string[]): Promise<Map<string, { final: number; base: number }>> {
  const out = new Map<string, { final: number; base: number }>();
  if (!productIds.length) return out;
  const { data, error } = await db.rpc("get_effective_prices", { p_product_ids: productIds });
  if (error) throw new Error(error.message);
  for (const r of (data ?? []) as { product_id: string; final_price: number; base_price: number }[]) {
    out.set(r.product_id, { final: Number(r.final_price), base: Number(r.base_price) });
  }
  return out;
}

export async function numericSetting(db: SupabaseClient, key: string, fallback: number): Promise<number> {
  const { data } = await db.from("app_settings").select("value").eq("key", key).maybeSingle();
  const n = Number(data?.value);
  return Number.isFinite(n) && data?.value !== undefined && data?.value !== null && data.value !== "" ? n : fallback;
}

export async function staffNames(db: SupabaseClient, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((i): i is string => Boolean(i)))];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const { data } = await db.from("profiles").select("id, full_name, email").in("id", unique);
  for (const p of data ?? []) out.set(p.id, p.full_name || p.email || "Staff");
  return out;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // The BOM makes Excel read Bangla names correctly.
  return "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
