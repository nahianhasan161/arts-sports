import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { labelHead, labelRef, labelScanHead, typedRef, type LabelRef } from "./label-code";
import { effectivePrices, explainPosError, listShowrooms, loadVariants, productCosts, staffNames } from "./server";
import type { TraceLot, TraceMove, TraceResult, TraceUnit } from "./trace-types";

/**
 * The story of a lot, a numbered piece or an item, from a scanned label
 * number, a typed "L12" / "P34", or a barcode / SKU.
 * SQL: 20261129100000_stock_lots_units.sql.
 */

type LotRow = {
  id: string; lot_no: number; variant_id: string; product_id: string | null; kind: "purchase" | "opening";
  receipt_id: string | null; supplier_id: string | null; unit_cost: number | null; cost: number | null; qty_in: number; received_at: string;
};
type UnitRow = { id: string; unit_no: number; variant_id: string; lot_id: string; showroom_id: string | null; status: TraceUnit["status"]; sale_id: string | null };
type MoveRow = { lot_id: string; showroom_id: string; delta: number; reason: string; reference_id: string | null; note: string | null; unit_ids: string[] | null; created_by: string | null; created_at: string };

const LOT_COLS = "id, lot_no, variant_id, product_id, kind, receipt_id, supplier_id, unit_cost, cost, qty_in, received_at";
const UNIT_COLS = "id, unit_no, variant_id, lot_id, showroom_id, status, sale_id";

function fail(message: string | undefined): never {
  throw new Error(explainPosError(message ?? "Not found"));
}

export async function trace(db: SupabaseClient, term: string, canSeeCost: boolean): Promise<TraceResult | null> {
  const q = term.trim();
  if (!q) return null;

  // 1. Which lot / piece / item is it?
  let ref: LabelRef | null = typedRef(q) ?? labelRef(q);
  let variantId: string | null = null;
  let lot: LotRow | null = null;
  let unit: UnitRow | null = null;

  if (ref?.kind === "unit") {
    const { data, error } = await db.from("stock_units").select(UNIT_COLS).eq("unit_no", ref.no).maybeSingle();
    if (error) fail(error.message);
    unit = (data as UnitRow | null) ?? null;
    if (unit) variantId = unit.variant_id;
  } else if (ref?.kind === "lot") {
    const { data, error } = await db.from("stock_lots").select(LOT_COLS).eq("lot_no", ref.no).maybeSingle();
    if (error) fail(error.message);
    lot = (data as LotRow | null) ?? null;
    if (lot) variantId = lot.variant_id;
  }

  // Links from the stock list / product form: "variant:<id>", or "product:<id>"
  // (its variant with the most stock).
  const direct = /^(variant|product):(.+)$/.exec(q);
  if (direct && direct[1] === "variant") variantId = direct[2];
  if (direct && direct[1] === "product") {
    const { data } = await db.from("product_variants").select("id, stock").eq("product_id", direct[2]).order("stock", { ascending: false }).limit(1).maybeSingle();
    if (!data) return null;
    variantId = data.id as string;
  }

  const head = labelScanHead(q);
  if (variantId && head) {
    // A label number: the lot / piece must belong to the scanned item, and
    // an old label's filler is not a reference.
    const [v] = await loadVariants(db, { variantIds: [variantId] });
    const code = v?.barcode || v?.sku || null;
    if (!v || !code || labelHead(code) !== head || !labelRef(q, code)) {
      ref = null;
      lot = null;
      unit = null;
      variantId = null;
    }
  }

  if (!variantId) {
    // A plain item label, a barcode or a SKU.
    const code = head ? `AS${head}` : q;
    const found = await loadVariants(db, { code });
    if (!found.length) return null;
    variantId = found[0].variant_id;
    ref = null;
  }

  // Lots follow product_stock; catch up anything the product editor changed.
  await db.rpc("stock_lot_sync_variant", { p_variant: variantId });

  if (unit && !lot) {
    const { data } = await db.from("stock_lots").select(LOT_COLS).eq("id", unit.lot_id).maybeSingle();
    lot = (data as LotRow | null) ?? null;
  }

  const [variants, showrooms, product] = await Promise.all([
    loadVariants(db, { variantIds: [variantId] }),
    listShowrooms(db),
    db.from("products").select("track_units").eq("id", (await db.from("product_variants").select("product_id").eq("id", variantId).maybeSingle()).data?.product_id ?? "").maybeSingle(),
  ]);
  const v = variants[0];
  if (!v) return null;
  const shopName = new Map(showrooms.map((s) => [s.id, s.name]));
  const nameOf = (id: string | null) => (id ? shopName.get(id) ?? "Store" : "");

  // 2. Lots to show: the one asked for, or (item view) every lot of the item.
  let lotRows: LotRow[];
  if (lot) lotRows = [lot];
  else {
    const { data, error } = await db.from("stock_lots").select(LOT_COLS).eq("variant_id", variantId).order("received_at", { ascending: false }).limit(60);
    if (error) fail(error.message);
    lotRows = (data ?? []) as LotRow[];
  }
  const lotIds = lotRows.map((l) => l.id);

  const [shelf, moves, suppliers, receipts, unitsRes] = await Promise.all([
    lotIds.length ? db.from("stock_lot_stock").select("lot_id, showroom_id, quantity").in("lot_id", lotIds) : Promise.resolve({ data: [], error: null }),
    lotIds.length
      ? (unit
          ? db.from("stock_lot_moves").select("lot_id, showroom_id, delta, reason, reference_id, note, unit_ids, created_by, created_at").contains("unit_ids", [unit.id]).order("created_at")
          : db.from("stock_lot_moves").select("lot_id, showroom_id, delta, reason, reference_id, note, unit_ids, created_by, created_at").in("lot_id", lotIds).order("created_at", { ascending: false }).limit(300))
      : Promise.resolve({ data: [], error: null }),
    db.from("suppliers").select("id, name").in("id", [...new Set(lotRows.map((l) => l.supplier_id).filter(Boolean))] as string[]),
    db.from("stock_receipts").select("id, receipt_no").in("id", [...new Set(lotRows.map((l) => l.receipt_id).filter(Boolean))] as string[]),
    unit
      ? Promise.resolve({ data: [unit], error: null })
      : db.from("stock_units").select(UNIT_COLS).eq("variant_id", variantId).eq("status", "in_stock").order("unit_no").limit(500),
  ]);
  if (shelf.error) fail(shelf.error.message);
  if (moves.error) fail(moves.error.message);
  const moveRows = (moves.data ?? []) as MoveRow[];
  const unitRows = (unitsRes.data ?? []) as UnitRow[];

  // Sale bills behind the moves and pieces.
  const saleIds = [...new Set([...moveRows.filter((m) => m.reason === "pos_sale").map((m) => m.reference_id), ...unitRows.map((u) => u.sale_id)].filter(Boolean))] as string[];
  const [sales, saleLines, unitNos, staff] = await Promise.all([
    saleIds.length ? db.from("pos_sales").select("id, receipt_no, created_at, customer_name, customer_phone").in("id", saleIds) : Promise.resolve({ data: [] }),
    saleIds.length ? db.from("pos_sale_items").select("sale_id, variant_id, unit_price, line_total, quantity").in("sale_id", saleIds).eq("variant_id", variantId) : Promise.resolve({ data: [] }),
    (() => {
      const ids = [...new Set(moveRows.flatMap((m) => m.unit_ids ?? []))];
      return ids.length ? db.from("stock_units").select("id, unit_no").in("id", ids.slice(0, 1000)) : Promise.resolve({ data: [] });
    })(),
    staffNames(db, moveRows.map((m) => m.created_by)),
  ]);
  type Sale = { id: string; receipt_no: string; created_at: string; customer_name: string | null; customer_phone: string | null };
  const sale = new Map(((sales.data ?? []) as Sale[]).map((s) => [s.id, s]));
  const salePrice = new Map<string, number>();
  for (const l of (saleLines.data ?? []) as { sale_id: string; line_total: number; quantity: number }[]) {
    salePrice.set(l.sale_id, Math.round((Number(l.line_total) / Math.max(1, Number(l.quantity))) * 100) / 100);
  }
  const unitNo = new Map(((unitNos.data ?? []) as { id: string; unit_no: number }[]).map((u) => [u.id, u.unit_no]));
  const supplierName = new Map(((suppliers.data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
  const receiptNo = new Map(((receipts.data ?? []) as { id: string; receipt_no: number | null }[]).map((r) => [r.id, r.receipt_no]));
  const lotNo = new Map(lotRows.map((l) => [l.id, l.lot_no]));

  // All moves of the shown lots, for the sold / returned / written-off counts.
  const allMoves = unit || moveRows.length >= 300
    ? (((await db.from("stock_lot_moves").select("lot_id, delta, reason").in("lot_id", lotIds)).data ?? []) as Pick<MoveRow, "lot_id" | "delta" | "reason">[])
    : moveRows;

  const lots: TraceLot[] = lotRows.map((l) => {
    const mine = allMoves.filter((m) => m.lot_id === l.id);
    const sum = (f: (m: Pick<MoveRow, "delta" | "reason">) => boolean) => mine.filter(f).reduce((s, m) => s + Math.abs(m.delta), 0);
    return {
      id: l.id,
      lot_no: l.lot_no,
      kind: l.kind,
      received_at: l.received_at,
      supplier: l.supplier_id ? supplierName.get(l.supplier_id) ?? null : null,
      supplier_id: l.supplier_id,
      receipt_id: l.receipt_id,
      receipt_no: l.receipt_id ? receiptNo.get(l.receipt_id) ?? null : null,
      unit_cost: canSeeCost && l.unit_cost !== null ? Number(l.unit_cost) : null,
      cost: canSeeCost && l.cost !== null ? Number(l.cost) : null,
      qty_in: l.qty_in,
      left: ((shelf.data ?? []) as { lot_id: string; showroom_id: string; quantity: number }[])
        .filter((s) => s.lot_id === l.id && s.quantity > 0)
        .map((s) => ({ showroom_id: s.showroom_id, name: nameOf(s.showroom_id), quantity: s.quantity })),
      sold: sum((m) => m.reason === "pos_sale"),
      returned: sum((m) => m.reason === "pos_return"),
      written_off: sum((m) => m.reason === "adjust_damaged" || m.reason === "adjust_lost"),
    };
  });

  const toUnit = (u: UnitRow): TraceUnit => {
    const s = u.sale_id ? sale.get(u.sale_id) : undefined;
    return {
      id: u.id,
      unit_no: u.unit_no,
      status: u.status,
      showroom_id: u.showroom_id,
      showroom: nameOf(u.showroom_id) || null,
      sale: s ? { id: s.id, receipt_no: s.receipt_no, at: s.created_at, customer: s.customer_name, phone: s.customer_phone, price: salePrice.get(s.id) ?? null } : null,
    };
  };

  const traceMoves: TraceMove[] = moveRows.map((m) => {
    const s = m.reason === "pos_sale" && m.reference_id ? sale.get(m.reference_id) : undefined;
    const purchase = (m.reason === "stock_in" || m.reason === "stock_in_fix") && m.reference_id ? receiptNo.get(m.reference_id) : undefined;
    return {
      at: m.created_at,
      reason: m.reason,
      delta: m.delta,
      showroom: nameOf(m.showroom_id),
      staff: m.created_by ? staff.get(m.created_by) ?? "Staff" : "",
      note: m.note,
      lot_no: lotNo.get(m.lot_id) ?? 0,
      ref_label: s ? s.receipt_no : m.reason === "pos_return" ? m.note : purchase != null ? `#${purchase}` : null,
      ref_kind: s || m.reason === "pos_return" ? "sale" : purchase != null ? "purchase" : null,
      ref_id: s ? s.id : purchase != null ? m.reference_id : null,
      units: (m.unit_ids ?? []).map((id) => unitNo.get(id)).filter((n): n is number => typeof n === "number"),
    };
  });

  return {
    kind: unit ? "unit" : lot ? "lot" : "item",
    item: {
      variant_id: v.variant_id,
      product_id: v.product_id,
      title: v.title,
      label: v.label,
      code: v.barcode || v.sku,
      image: v.image,
      track_units: product.data?.track_units === true,
    },
    lot: lot ? lots[0] : null,
    unit: unit ? toUnit(unit) : null,
    lots: lot ? [] : lots,
    units: unit ? [] : unitRows.map(toUnit),
    moves: traceMoves,
    can_see_cost: canSeeCost,
  };
}

/**
 * Label prices: `unit_cost` = the buying price typed on the purchase, which is
 * what staff know. `cost` (the bill's discount / transport shared in) is for
 * profit sums only, so it is just the fallback here.
 */

/** Lots with stock and numbered pieces in stock, for printing labels. */
export async function lotsForLabels(db: SupabaseClient, variantIds: string[], showroomId?: string | null) {
  if (!variantIds.length) return { lots: [], units: [] };
  await Promise.all(variantIds.slice(0, 50).map((id) => db.rpc("stock_lot_sync_variant", { p_variant: id })));
  const { data: lots, error } = await db.from("stock_lots").select("id, lot_no, variant_id, kind, received_at, unit_cost, cost").in("variant_id", variantIds).order("received_at", { ascending: false });
  if (error) fail(error.message);
  const ids = (lots ?? []).map((l) => l.id as string);
  let shelfQuery = db.from("stock_lot_stock").select("lot_id, showroom_id, quantity").in("lot_id", ids.length ? ids : ["-"]).gt("quantity", 0);
  if (showroomId) shelfQuery = shelfQuery.eq("showroom_id", showroomId);
  let unitQuery = db.from("stock_units").select("id, unit_no, variant_id, lot_id, showroom_id").in("variant_id", variantIds).eq("status", "in_stock").order("unit_no").limit(2000);
  if (showroomId) unitQuery = unitQuery.eq("showroom_id", showroomId);
  const [shelf, units] = await Promise.all([shelfQuery, unitQuery]);
  if (shelf.error) fail(shelf.error.message);
  if (units.error) fail(units.error.message);
  const left = new Map<string, number>();
  for (const s of shelf.data ?? []) left.set(s.lot_id as string, (left.get(s.lot_id as string) ?? 0) + Number(s.quantity));
  return {
    lots: (lots ?? []).map((l) => ({ id: l.id as string, lot_no: Number(l.lot_no), variant_id: l.variant_id as string, kind: l.kind as string, received_at: l.received_at as string, cost: (l.unit_cost ?? l.cost) === null ? null : Number(l.unit_cost ?? l.cost), left: left.get(l.id as string) ?? 0 })),
    units: (units.data ?? []).map((u) => ({ id: u.id as string, unit_no: Number(u.unit_no), variant_id: u.variant_id as string, lot_id: u.lot_id as string })),
  };
}

/**
 * One supplier purchase's labels: its lots with item names and codes, plus
 * the lines that have no lot (products without colour/size, and purchases
 * saved before the lots migration). Those get plain item labels (lot_no 0).
 */
export async function purchaseLabels(db: SupabaseClient, receiptId: string) {
  const [{ data: lots, error }, { data: receipt }, { data: items, error: itemsError }] = await Promise.all([
    db.from("stock_lots").select("id, lot_no, variant_id, qty_in, unit_cost, cost").eq("receipt_id", receiptId).order("lot_no"),
    db.from("stock_receipts").select("id, receipt_no, created_at").eq("id", receiptId).maybeSingle(),
    db.from("stock_receipt_items").select("*").eq("receipt_id", receiptId),
  ]);
  if (error) fail(error.message);
  if (itemsError) fail(itemsError.message);
  const rows = (lots ?? []) as { id: string; lot_no: number; variant_id: string; qty_in: number; unit_cost: number | null; cost: number | null }[];
  const lines = (items ?? []) as { id: string; variant_id: string | null; product_id?: string | null; quantity: number; unit_cost: number | null }[];
  const withLot = new Set(rows.map((l) => l.variant_id));
  const loose = lines.filter((i) => (i.variant_id ? !withLot.has(i.variant_id) : !!i.product_id) && Number(i.quantity) > 0);
  const plainIds = [...new Set(loose.map((i) => (i.variant_id ? null : i.product_id)).filter(Boolean))] as string[];
  const [variants, units, plain] = await Promise.all([
    loadVariants(db, { variantIds: [...new Set([...rows.map((l) => l.variant_id), ...(loose.map((i) => i.variant_id).filter(Boolean) as string[])])] }),
    rows.length ? db.from("stock_units").select("id, unit_no, lot_id").in("lot_id", rows.map((l) => l.id)).order("unit_no") : Promise.resolve({ data: [] }),
    plainIds.length ? db.from("products").select("id, title").in("id", plainIds) : Promise.resolve({ data: [] }),
  ]);
  const byVariant = new Map(variants.map((v) => [v.variant_id, v]));
  // Selling price for the labels; a missing price just leaves it off the label.
  const productIds = [...new Set([...variants.map((v) => v.product_id), ...plainIds])];
  const [prices, costs] = await Promise.all([
    effectivePrices(db, productIds).catch(() => new Map<string, { final: number; base: number }>()),
    productCosts(db, productIds),
  ]);
  // A purchase saved without a price: the item's own buying price.
  const ownCost = (v: { cost_price: number | null; product_id: string } | undefined, productId?: string | null) => v?.cost_price ?? costs.get(v?.product_id ?? productId ?? "") ?? null;
  const priceOf = (productId: string | null | undefined) => (productId ? prices.get(productId)?.final ?? null : null);
  const plainTitle = new Map(((plain.data ?? []) as { id: string; title: string }[]).map((p) => [p.id, p.title]));
  const unitRows = (units.data ?? []) as { id: string; unit_no: number; lot_id: string }[];
  const num = (n: number | null) => (n === null || n === undefined ? null : Number(n));
  return {
    receipt_no: (receipt?.receipt_no as number | null | undefined) ?? null,
    at: (receipt?.created_at as string | undefined) ?? null,
    lots: [
      ...rows.map((l) => {
        const v = byVariant.get(l.variant_id);
        return {
          lot_no: Number(l.lot_no),
          qty: l.qty_in,
          cost: num(l.unit_cost ?? l.cost) ?? ownCost(v),
          title: v?.title ?? "",
          label: v?.label ?? "",
          code: v?.barcode ?? v?.sku ?? null,
          price: priceOf(v?.product_id),
          units: unitRows.filter((u) => u.lot_id === l.id).map((u) => Number(u.unit_no)),
        };
      }),
      ...loose.map((i) => {
        const v = i.variant_id ? byVariant.get(i.variant_id) : undefined;
        return {
          lot_no: 0,
          qty: Number(i.quantity),
          cost: num(i.unit_cost) ?? ownCost(v, i.product_id),
          title: v ? v.title : plainTitle.get(i.product_id as string) ?? "",
          label: v?.label ?? "",
          // A product without colour/size is found at the register by its id (see buildIndex in catalog-store.ts).
          code: v ? v.barcode ?? v.sku ?? null : (i.product_id as string),
          price: priceOf(v ? v.product_id : (i.product_id as string)),
          units: [] as number[],
        };
      }),
    ],
  };
}
