/** Shapes for the "find a piece" screen and its API (no server code here). */

export interface TraceItem {
  variant_id: string;
  product_id: string;
  title: string;
  label: string;
  code: string | null;
  image: string | null;
  track_units: boolean;
}

export interface TraceShelf {
  showroom_id: string;
  name: string;
  quantity: number;
}

export interface TraceLot {
  id: string;
  lot_no: number;
  kind: "purchase" | "opening";
  received_at: string;
  supplier: string | null;
  supplier_id: string | null;
  receipt_id: string | null;
  receipt_no: number | null;
  /** Price on the supplier's bill / real cost with discount and transport shared. Null for staff without a cost permission. */
  unit_cost: number | null;
  cost: number | null;
  qty_in: number;
  left: TraceShelf[];
  sold: number;
  returned: number;
  written_off: number;
}

export interface TraceUnit {
  id: string;
  unit_no: number;
  status: "in_stock" | "sold" | "damaged" | "lost" | "moving" | "removed";
  showroom: string | null;
  showroom_id: string | null;
  sale: { id: string; receipt_no: string; at: string; customer: string | null; phone: string | null; price: number | null } | null;
}

export interface TraceMove {
  at: string;
  reason: string;
  delta: number;
  showroom: string;
  staff: string;
  note: string | null;
  lot_no: number;
  /** Bill / purchase number when the move came from one. */
  ref_label: string | null;
  ref_kind: "sale" | "purchase" | null;
  ref_id: string | null;
  units: number[];
}

export interface TraceResult {
  kind: "lot" | "unit" | "item";
  item: TraceItem;
  lot: TraceLot | null;
  unit: TraceUnit | null;
  /** Item view: every lot that still has stock (and the latest ones). */
  lots: TraceLot[];
  /** Item view: numbered pieces in stock. */
  units: TraceUnit[];
  moves: TraceMove[];
  can_see_cost: boolean;
}
