/** Shapes shared by the POS screens and their API routes (no server code here). */

import type { DesignCategoryRow, DesignRow } from "@/lib/custom-jersey/designs";

export interface PosVariant {
  variant_id: string | null;
  label: string;
  sku: string | null;
  barcode: string | null;
  available: number;
  /** Not in the shop: what a supplier has and in how many days it can come (sold as a pre-order). */
  bring?: SupplierHas;
}

export interface SupplierHas {
  n: number;
  days: number;
}

export interface PosProduct {
  product_id: string;
  title: string;
  image: string | null;
  price: number;
  base_price: number;
  variants: PosVariant[];
  /** Every piece has its own number: sold by scanning each piece's label (20261129100000). */
  track_units?: boolean;
}

export const PAY_METHODS = ["cash", "card", "bkash", "nagad", "other"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export interface CartLine {
  key: string;
  product_id: string;
  variant_id: string | null;
  title: string;
  label: string;
  price: number;
  available: number;
  quantity: number;
  discount: number;
  /** Register only: a % off the line, or a new unit price (sent as a discount). */
  pct?: number;
  unit?: number;
  /** Lot numbers read off scanned labels (the sale takes from these lots first). */
  lot_nos?: number[];
  /** Numbered pieces scanned into this line; set for products sold piece by piece. */
  unit_nos?: number[];
  track?: boolean;
}

/** The ৳ off one bill line, from a fixed amount, a % or a lowered unit price. */
export function lineDiscount(l: CartLine): number {
  const gross = l.price * l.quantity;
  const off = l.unit != null ? (l.price - l.unit) * l.quantity : l.pct != null ? (gross * l.pct) / 100 : l.discount;
  return Math.round(Math.min(gross, Math.max(0, off)) * 100) / 100;
}

/**
 * The price agreed for the whole bill: what the customer pays (`agreed`) against
 * what the goods come to. Less = a bill discount, more = an extra charge.
 */
export function agreedSplit(goods: number, agreed: number): { discount: number; extra: number } {
  const diff = Math.round((goods - Math.max(0, agreed)) * 100) / 100;
  return { discount: Math.max(0, diff), extra: Math.max(0, -diff) };
}

/** One way the customer pays now. An empty amount = whatever is left of the bill. */
export interface PayRow {
  method: PayMethod;
  amount: string;
  reference: string;
}

/**
 * The payment rows under the bill, in taka: what each row takes, what stays
 * due and what cash goes back. Only cash can be more than the bill
 * (`over` = another method is too high; the sale function refuses it too).
 */
export function payNow(total: number, rows: PayRow[]): { amounts: number[]; paid: number; due: number; change: number; over: boolean } {
  const cents = (n: number) => Math.round(n * 100) / 100;
  let left = cents(total - rows.reduce((s, r) => s + (r.amount === "" ? 0 : Number(r.amount) || 0), 0));
  const amounts = rows.map((r) => {
    if (r.amount !== "") return Number(r.amount) || 0;
    const rest = Math.max(0, left);
    left = 0;
    return rest;
  });
  const paid = cents(amounts.reduce((s, n) => s + n, 0));
  const cash = rows.reduce((s, r, i) => s + (r.method === "cash" ? amounts[i] : 0), 0);
  const change = Math.max(0, cents(paid - total));
  return { amounts, paid, due: Math.max(0, cents(total - paid)), change, over: change > cash + 0.001 };
}

export interface SaleDetail {
  sale: {
    id: string;
    receipt_no: string;
    customer_name: string | null;
    customer_phone: string | null;
    /** Home-delivery address (20261119120000); missing on older rows. */
    customer_address?: string | null;
    subtotal: number;
    discount_total: number;
    coupon_code: string | null;
    coupon_discount: number;
    /** Loyalty points (20261129120000); missing before it. */
    points_used?: number;
    points_discount?: number;
    points_earned?: number;
    /** Taken on top of the goods' price (20261222100000); missing before it. */
    extra_charge?: number;
    /** Still to be paid, and goods left to collect later (20261223100000); missing before it. */
    due_amount?: number;
    pickup_status?: "taken" | "waiting";
    picked_up_at?: string | null;
    total: number;
    cash_tendered: number;
    change_due: number;
    refunded_total: number;
    status: string;
    note: string | null;
    staff: string;
    created_at: string;
    session_id?: string | null;
    customer_id?: string | null;
  };
  items: {
    id: string;
    product_id: string | null;
    variant_id: string | null;
    title: string;
    variant_label: string | null;
    sku: string | null;
    quantity: number;
    unit_price: number;
    discount: number;
    line_total: number;
    returned_quantity: number;
  }[];
  /** Pre-ordered pieces of this bill still at a supplier (20261224100000). */
  to_bring?: { sale_item_id: string; quantity: number }[];
  payments: { id: string; type: "charge" | "refund"; method: string; amount: number; reference: string | null; created_at: string }[];
  returns: {
    id: string;
    reason: string | null;
    refund_amount: number;
    refund_method: string;
    created_at: string;
    /** Value of the goods taken back, before a part refund (20261128110000). */
    full_amount?: number | null;
    /** The part of it that was never paid: it came off the due, no money moved. */
    due_cancelled?: number;
    restocked?: boolean;
    items?: { sale_item_id: string; quantity: number }[];
    /** Who took it back. */
    staff?: string;
  }[];
  showroom: { name: string; address: string | null } | null;
  /** The cash drawer the bill was rung up in. */
  session?: { id: string; opened_at: string; closed_at: string | null; status: string; staff: string } | null;
}

export const taka = (n: number | string | null | undefined) => `৳${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(n) || 0)}`;

/* ---------------------------------------------------------------------------
 * Register catalogue kept on the device (api/admin/pos/catalog + stock).
 * The catalogue has no stock: stock comes from its own small, frequent call.
 * ------------------------------------------------------------------------- */

export interface CatalogVariant {
  variant_id: string;
  label: string;
  sku: string | null;
  barcode: string | null;
}

export interface CatalogProduct {
  product_id: string;
  title: string;
  image: string | null;
  price: number;
  base_price: number;
  category_id: string | null;
  sub_category_id: string | null;
  sku: string | null;
  /** Active variants. Empty = the product is sold as one item (stock on the product). */
  variants: CatalogVariant[];
  /** Sold piece by piece (scan each label). */
  track_units?: boolean;
}

export interface CatalogCategory {
  id: string;
  name: string;
  image: string | null;
}

export interface PosCatalog {
  /** Hash of the content: equal version = nothing changed. */
  version: string;
  products: CatalogProduct[];
  categories: CatalogCategory[];
  /** Published custom-jersey designs, gallery order (missing in copies saved before they were added). */
  designs?: DesignRow[];
  designCategories?: DesignCategoryRow[];
}

export interface PosStock {
  showroom_id: string;
  /** variant_id -> on the shelf minus what online orders hold. */
  variants: Record<string, number>;
  /** product_id -> stock, for products without variants. */
  plain: Record<string, number>;
  /** variant_id -> free at suppliers (missing in copies saved before it was added). */
  supplier?: Record<string, SupplierHas>;
  at: string;
}
