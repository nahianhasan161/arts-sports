/**
 * Custom jersey (roadmap Phase 3): shared shapes for the browser and the server.
 * The tables are in supabase/migrations/20261113100000_custom_jersey.sql.
 */

export const SPORTS = ["football", "cricket", "badminton", "running", "other"] as const;
export type Sport = (typeof SPORTS)[number];

export const PATTERNS = ["plain", "stripes", "hoops", "sash", "halves", "chevron", "side-panels", "sleeves"] as const;
export type Pattern = (typeof PATTERNS)[number];

export const SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL"] as const;
/** Boys' (kids') jersey sizes, by chest width in inches as the factory labels them. */
export const BOYS_SIZES = ["20", "22", "24", "26", "28", "30", "32", "34"] as const;
/** Size value for a piece made to the player's own measurements. */
export const CUSTOM_SIZE = "CUSTOM";

/** Men is the default; boys use BOYS_SIZES. */
export type Fit = "men" | "boys";
export const FITS: Fit[] = ["men", "boys"];

export type Sleeve = "short" | "full";
/**
 * The jersey type: "round" = T-shirt (no collar), "polo" = polo (with a collar).
 * "v" (V neck) is kept for old orders; new orders choose T-shirt or polo, and a
 * picture tagged "collar" shows the exact neck/collar when the design doesn't.
 */
export type Collar = "round" | "v" | "polo";
/** The two choices offered for new orders. */
export const JERSEY_TYPES = ["round", "polo"] as const;
export type Source = "upload" | "template" | "ai";

/** How the logo is made. "print" is printed with the jersey (free by default); the others cost extra. */
export const LOGO_TYPES = ["print", "dtf", "silicon", "embroidery"] as const;
export type LogoType = (typeof LOGO_TYPES)[number];

export const STATUSES = [
  "submitted",
  "in_review",
  "changes_needed",
  "price_sent",
  "approved",
  "queued",
  "mockup_sent",
  "revision_requested",
  "printing",
  "cutting",
  "sewing",
  "qc",
  "ready",
  "delivered",
  "rejected",
  "cancelled",
] as const;
export type CustomOrderStatus = (typeof STATUSES)[number];

/** Production steps in order (mockup, print, then cut); the customer page shows these as a progress line. */
export const PRODUCTION_STEPS: CustomOrderStatus[] = ["queued", "mockup_sent", "printing", "cutting", "sewing", "qc", "ready", "delivered"];

const BEFORE_PRICE_OK: CustomOrderStatus[] = ["submitted", "in_review", "changes_needed", "price_sent"];

/** The mockup is with the customer, or being changed for them. */
export const MOCKUP_STAGE: CustomOrderStatus[] = ["mockup_sent", "revision_requested"];

/**
 * Before the customer confirms the price. Cancelling is only possible here, and no money is taken.
 * The mockup comes after the advance (owner, 2026-12-22). Orders from before that got their mockup
 * first: at the mockup stage with no approved_at, their price is not confirmed yet.
 */
export function isBeforeApproval(o: { status: CustomOrderStatus; approved_at: string | null }): boolean {
  return BEFORE_PRICE_OK.includes(o.status) || (MOCKUP_STAGE.includes(o.status) && !o.approved_at);
}

export const CLOSED: CustomOrderStatus[] = ["delivered", "rejected", "cancelled"];

/**
 * What staff may move an order to from each status. Customer moves
 * (confirm the price or the design, ask for a revision, resubmit, cancel) and the
 * automatic approved -> queued on payment are not in this table. price_sent and
 * mockup_sent are reached by sending a price / a mockup, not by a plain move.
 * Read it through staffMoves().
 */
const STAFF_TRANSITIONS: Record<CustomOrderStatus, CustomOrderStatus[]> = {
  submitted: ["in_review", "changes_needed", "rejected"],
  in_review: ["changes_needed", "rejected"],
  changes_needed: ["in_review", "rejected"],
  price_sent: ["changes_needed", "rejected"],
  approved: [],
  // Straight to printing = the customer said the design is OK (in the shop, by phone, a repeat order).
  queued: ["printing"],
  mockup_sent: ["printing", "queued"],
  revision_requested: ["printing", "queued"],
  printing: ["cutting", "queued"],
  cutting: ["sewing", "printing"],
  sewing: ["qc", "cutting"],
  qc: ["ready", "sewing"],
  ready: ["delivered", "qc"],
  delivered: [],
  rejected: [],
  cancelled: [],
};

export function staffMoves(o: { status: CustomOrderStatus; approved_at: string | null }): CustomOrderStatus[] {
  if (MOCKUP_STAGE.includes(o.status) && isBeforeApproval(o)) return ["rejected"];
  return STAFF_TRANSITIONS[o.status];
}

/** Final price can be sent (or sent again) to the customer. */
export const canSendPrice = (o: { status: CustomOrderStatus; approved_at: string | null }) => isBeforeApproval(o) && o.status !== "changes_needed";

/** A mockup can be sent: from the queue on, until printing starts. */
export const canSendMockup = (o: { status: CustomOrderStatus }) => o.status === "queued" || MOCKUP_STAGE.includes(o.status);

/** Production steps the shop counter may move an order between (review, price, mockup and reject stay on the online board). */
export const COUNTER_STEPS = ["queued", "printing", "cutting", "sewing", "qc", "ready"] as const satisfies readonly CustomOrderStatus[];

/** Price groups of the fabrics, cheapest first. Names and one-line texts: i18n `customJersey.fabric.cat`. */
export const FABRIC_CATEGORIES = ["basic", "premium", "exclusive"] as const;
export type FabricCategory = (typeof FABRIC_CATEGORIES)[number];

export interface Fabric {
  id: string;
  slug: string;
  name_en: string;
  name_bn: string | null;
  description_en: string | null;
  description_bn: string | null;
  image_url: string | null;
  /** Price group (null / missing = none, shown after the groups). */
  category?: FabricCategory | null;
  /** Price of one piece ordered alone: T-shirt, half sleeve. */
  price_per_piece: number;
  /**
   * Price per piece from `min` pieces upwards (sorted by min). The last step is the fabric's lowest
   * price; staff type only the two ends, slideTiers() makes the steps. Empty = one price for any quantity.
   */
  price_tiers?: FabricPriceTier[] | null;
  display_order: number;
  is_active: boolean;
}

export interface FabricPriceTier {
  min: number;
  price: number;
}

/**
 * "1 piece from ৳550, ৳320 each on 10+ pieces" (`from` 1 = the same at any quantity). Always show `one`
 * first: making a single jersey is the shop's main selling point (owner, 2026-12-11).
 */
export interface StartPrice {
  /** Cheapest jersey ordered alone. */
  one: number;
  price: number;
  from: number;
}

export interface JerseyTemplate {
  id: string;
  slug: string;
  sport: Sport;
  name_en: string;
  name_bn: string | null;
  pattern: Pattern;
  default_colors: string[];
  display_order: number;
  is_active: boolean;
}

export interface PricingConfig {
  /** Discount on the fabric price from `min` pieces upwards. Sorted by min. */
  tiers: { min: number; discount_percent: number }[];
  /** Pieces from which a collar is charged: a smaller order gets its collar free (1 = always charged). */
  collar_from: number;
  /** Taka per piece. Names and numbers are free (0); a 0 price shows as "free". */
  extras: {
    name: number;
    number: number;
    full_sleeve: number;
    shorts: number;
    polo_collar: number;
    logo_print: number;
    logo_dtf: number;
    logo_silicon: number;
    logo_embroidery: number;
  };
  /** Needed sooner than normal_days: +percent. Nothing sooner than min_days. */
  rush: { normal_days: number; min_days: number; percent: number };
  advance_percent: number;
  free_revisions: number;
  /**
   * Lowest price per piece for an order of several designs (0 = no floor). The
   * quantity discount never takes the average price per piece below this.
   */
  min_per_piece: number;
  /**
   * Logo types the customer has to talk to us about before they are settled
   * (e.g. silicon, embroidery): picking one on the site opens a box with our
   * WhatsApp / phone / social links. The choice still goes on the order.
   */
  ask_first: LogoType[];
  /** Choices staff add, edit and delete themselves (POS custom jersey panel). See JerseyOptions. */
  options: JerseyOptions;
}

/**
 * One choice in a staff-managed list (sleeve, collar, extra, logo), with its
 * price per piece. Saved inside the price table (app_settings.custom_jersey_pricing),
 * so changing a price needs no migration; the server prices from this list.
 */
export interface JerseyOption {
  id: string;
  name_en: string;
  name_bn: string | null;
  /** Taka per piece; 0 = free. */
  price: number;
}
/** `full` = long sleeve (saved as sleeve "full" on the order). */
export interface SleeveOption extends JerseyOption {
  full: boolean;
}
/** Which jersey type the collar belongs to: T-shirt ("round") or polo. */
export interface CollarOption extends JerseyOption {
  type: (typeof JERSEY_TYPES)[number];
}
/** `means` ties the extra to the order's names / numbers / shorts flags (production lists read those). */
export interface ExtraOption extends JerseyOption {
  means: "names" | "numbers" | "shorts" | null;
}
/** A size staff define with its body measurements in inches. */
export interface SizeOption {
  id: string;
  label: string;
  chest: number | null;
  length: number | null;
  /** Pant sizes only: waist (inches). `length` is then the pant length. */
  waist?: number | null;
}
export interface JerseyOptions {
  sleeves: SleeveOption[];
  collars: CollarOption[];
  extras: ExtraOption[];
  logos: JerseyOption[];
  sizes: SizeOption[];
  /** Sizes for pant-only designs: waist / length instead of chest / length. */
  pant_sizes: SizeOption[];
  /** Pant / shorts styles, price per pant. A player gets a pant when their row has a pant size. */
  pants: JerseyOption[];
}
export type OptionGroup = keyof JerseyOptions;
export const OPTION_GROUPS: OptionGroup[] = ["sleeves", "collars", "extras", "logos", "sizes", "pant_sizes", "pants"];

/** What an order picked from the option lists (ids), sent by the POS panel. */
export interface OptionChoice {
  sleeve: string | null;
  collar: string | null;
  extras: string[];
  logo: string | null;
}

export const DEFAULT_PRICING: PricingConfig = {
  tiers: [
    { min: 1, discount_percent: 0 },
  ],
  // Owner's prices (2026-12-11): collar +20 from 5 pieces, full sleeve +50, printed and DTF logos free.
  collar_from: 5,
  extras: { name: 0, number: 0, full_sleeve: 50, shorts: 250, polo_collar: 20, logo_print: 0, logo_dtf: 0, logo_silicon: 40, logo_embroidery: 40 },
  rush: { normal_days: 6, min_days: 3, percent: 20 },
  advance_percent: 30,
  free_revisions: 2,
  min_per_piece: 0,
  ask_first: ["silicon", "embroidery"],
  options: { sleeves: [], collars: [], extras: [], logos: [], sizes: [], pant_sizes: [], pants: [] },
};

export interface RosterRow {
  player_name: string;
  player_number: string;
  size: string;
  sleeve: Sleeve;
  /** Missing = men. */
  fit?: Fit;
  /** Body measurements in inches. Chest + length are required when size is CUSTOM. */
  chest?: number | null;
  length?: number | null;
  /** Optional; also allowed on a standard size when only the sleeve is made longer/shorter. */
  sleeve_length?: number | null;
  /** Which design of the order this player belongs to (OrderItem.id). Missing on single-design orders. */
  item_id?: string | null;
  /** The player's pant size (a jersey size or a custom text). Null / missing = no pant. */
  pant_size?: string | null;
}

export interface UploadedFile {
  path: string;
  name: string;
  mime: string;
  size: number;
  kind: "design" | "reference" | "logo" | "preview";
  /** What the picture shows: a part tag in the writer's language ("Collar" / "কলার", see customJersey.upload.tags) and/or a note. */
  note?: string;
  /** Set when staff picked a catalogue product as the reference; `path` is then that product's public image URL. */
  product_id?: string;
  /** Set when staff picked one of our gallery designs (custom_gallery); `path` is then its public image URL. */
  design_id?: string;
  /** Gallery design picks: all of that design's pictures (cover first), so they can be browsed. */
  images?: string[];
}

export interface TemplateDesign {
  pattern: Pattern;
  colors: string[];
  team_name: string;
  name: string;
  number: string;
  logo_path: string | null;
  preview_path: string | null;
}

export interface CustomJerseyConfig {
  fabrics: Fabric[];
  templates: JerseyTemplate[];
  pricing: PricingConfig;
  delivery: { dhaka: number; outside: number };
  onlinePayment: boolean;
  /** Shop details for "pick up from the shop" (Receipt settings); null when no address is set. */
  pickup?: { name: string; address: string; phone: string; hours: string; map: { link: string; embed: string } | null } | null;
}

/** What the customer's page and the admin drawer both read. */
export interface CustomOrderDetail {
  id: string;
  order_number: string;
  access_token?: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  locale: "bn" | "en";
  channel: string;
  source: Source;
  sport: Sport;
  template_id: string | null;
  design: Partial<TemplateDesign>;
  files: UploadedFile[];
  notes: string | null;
  fabric_id: string | null;
  fabric_name: string | null;
  sleeve: Sleeve;
  collar: Collar;
  with_shorts: boolean;
  with_names: boolean;
  with_numbers: boolean;
  with_logo: boolean;
  quantity: number;
  needed_by: string | null;
  is_rush: boolean;
  delivery_method: "delivery" | "pickup";
  delivery_zone: "dhaka" | "outside" | null;
  delivery_address: string | null;
  delivery_charge: number;
  estimated_price: number;
  estimate_breakdown: Record<string, unknown>;
  final_price: number | null;
  advance_amount: number | null;
  /** Loyalty points spent on this order and the ৳ they took off the price (20261129120000). */
  points_used?: number;
  points_discount?: number;
  points_earned?: number;
  status: CustomOrderStatus;
  status_reason: string | null;
  revision_count: number;
  approved_at: string | null;
  gallery_consent: boolean;
  assigned_to: string | null;
  due_date: string | null;
  staff_note?: string | null;
  created_at: string;
  updated_at: string;
  delivered_at: string | null;
  paid_total: number;
  roster: (RosterRow & { id: string; position: number })[];
  /** The designs of the order (several per order). Empty on orders taken before designs were split. */
  items: OrderItem[];
  mockups: { id: string; version: number; images: string[]; note: string | null; created_at: string }[];
  messages: { id: string; author: "customer" | "staff"; body: string; created_at: string }[];
  events: { id: string; from_status: string | null; to_status: string; actor: string; note: string | null; created_at: string }[];
  payments: {
    id: string;
    kind: string;
    method: string;
    amount: number;
    status: string;
    trx_id: string | null;
    note: string | null;
    created_at: string;
    paid_at: string | null;
  }[];
}

/**
 * How the order's logo is made: kept in estimate_breakdown.logoType (next to the
 * logo price it decided). Null = no logo; old orders with a logo and no type = "print"
 * is not assumed, they return null with `with_logo` still true.
 */
export function logoTypeOf(o: { with_logo?: boolean; estimate_breakdown?: Record<string, unknown> | null }): LogoType | null {
  const v = o.estimate_breakdown?.logoType;
  return o.with_logo && typeof v === "string" && (LOGO_TYPES as readonly string[]).includes(v) ? (v as LogoType) : null;
}

/** "polo" for a polo collar, else "round" (T-shirt; old V-neck orders count as T-shirt). */
export const jerseyTypeOf = (collar: Collar | string | null | undefined): (typeof JERSEY_TYPES)[number] => (collar === "polo" ? "polo" : "round");

/** Total the customer owes: the final price plus delivery, less any points spent. */
export function orderTotal(o: Pick<CustomOrderDetail, "final_price" | "delivery_charge"> & { points_discount?: number | null }): number {
  return Math.max(0, Number(o.final_price ?? 0) + Number(o.delivery_charge ?? 0) - Number(o.points_discount ?? 0));
}

export function isOverdue(o: Pick<CustomOrderDetail, "due_date" | "status" | "approved_at">, today = new Date()): boolean {
  if (!o.due_date) return false;
  if (isBeforeApproval(o) || ["approved", "ready", ...CLOSED].includes(o.status)) return false;
  return o.due_date < today.toISOString().slice(0, 10);
}

/**
 * One design of an order. An order can hold several, each with its own pictures,
 * fabric, jersey type, options and pant; its players are the roster rows with this
 * item_id. Stored in custom_orders.items (migration 20261121100000).
 */
export interface OrderItem {
  /** "d1", "d2"... unique inside the order. */
  id: string;
  title: string;
  /** false = pant only (no jersey). */
  jersey: boolean;
  fabric_id: string | null;
  fabric_name: string | null;
  jersey_type: (typeof JERSEY_TYPES)[number];
  /** Picks from the option lists (ids); only used when `jersey` is true. */
  choice: OptionChoice;
  /** The pant style (options.pants id) and its fabric; null = no pant offered on this design. */
  pant: { option: string | null; fabric_id: string | null; fabric_name: string | null } | null;
  notes: string | null;
  /** Indexes into the order's `files` (pictures of this design: front, back, collar, logo...). */
  files: number[];
}
