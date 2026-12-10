export type UserRole = "user" | "staff" | "admin" | "super_admin";

export type UserStatus = "active" | "banned" | "deleted";

/**
 * Visual style of a badge.
 *
 * Canonical here rather than in lib/badges so the domain unions live together;
 * badges.ts re-exports it for the display layer.
 *
 * A product's own badge is always `discount`, because it is derived from the
 * discount the product actually has. The other three are claims that are not
 * about price -- a seasonal, a "new arrival", a "popular" signal -- and a
 * promotion is the only surface that can make them, since a promotion is
 * something with dates and an owner behind it.
 */
export type BadgeType = "discount" | "new" | "festive" | "popular";

export interface Profile {
  id: string;
  full_name: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  avatar_url: string | null;
  role: UserRole;
  status: UserStatus;
  banned_at: string | null;
  deleted_at: string | null;
  updated_at: string;
  /**
   * A COPY of auth.users.email, maintained by the `on_auth_user_email_changed`
   * trigger. It was absent from this type even though the column has existed
   * since the table was created, and the omission is not cosmetic: with no
   * `email` to read, the admin user list had to call `auth.admin.listUsers()` to
   * recover addresses, and that call needs a service_role key and failed on
   * every request.
   *
   * auth.users remains the source of truth. This is a copy, so it can only be
   * as fresh as its trigger.
   */
  email: string | null;
}

export interface ProductColor {
  name: string;
  hex: string;
}

export interface ProductSize {
  size: string;
  chest: string;
  stock: number;
}

/** A canonical size label, from the `sizes` table. */
export interface SizeOption {
  id: string;
  /** Stored label, e.g. "m". */
  name: string;
  /** Shown to shoppers, e.g. "M" or "32". */
  display_name: string;
  type: string;
  is_active: boolean;
  display_order: number;
}

/**
 * One purchasable option: a colour, a size, or a specific pair.
 *
 * `color_id` and `size_id` are nullable on purpose. A null means the option
 * does not vary on that axis, not that it is unknown, and
 * `resolve_order_variant()` relies on that distinction: it treats a null as
 * "does not narrow the match" and refuses anything still ambiguous.
 *
 * `variant_key` is a generated column ("<color_id>:<size_id>") and is never
 * written by a client.
 */
export interface ProductVariant {
  id: string;
  product_id: string;
  color_id: string | null;
  size_id: string | null;
  variant_key: string;
  sku: string | null;
  regular_price_override: number | null;
  stock: number;
  is_active: boolean;
  /** Joined for the editor; not a column of product_variants. */
  color_name?: string | null;
  color_hex?: string | null;
  size_name?: string | null;
}

/** The draft shape the editor sends for a single cell of the matrix. */
export interface VariantDraft {
  color_id: string | null;
  size_id: string | null;
  stock: number;
  price_override: string | null;
  sku: string | null;
  is_active: boolean;
}

/**
 * A colour offered by a product.
 *
 * The canonical record is ColorPalette; is_active is optional because older
 * rows and the palette route's response may omit it, and an absent flag is
 * treated as available rather than as excluding the colour from the form.
 */
export type ColorOption = ColorPalette & { is_active?: boolean };


export interface Product {
  id: string;
  slug: string;
  title: string;
  title_bn?: string | null;
  short_description_bn?: string | null;
  description_bn?: string | null;
  category: string;
  sub_category?: string;
  /** FK columns present in the live schema; used to scope size charts. */
  category_id?: string | null;
  sub_category_id?: string | null;
  description: string;
  /**
   * Plain-text summary for cards, search rows and meta descriptions. The
   * `description` field is rich HTML and must not be dropped into an attribute;
   * this is the field written for that purpose. Optional, because products
   * created before it existed do not have one.
   */
  short_description?: string | null;
  price: number;
  original_price: number;
  /** Pre-discount price. Present in the live schema; drives promotion maths. */
  regular_price?: number | null;
  discount_type?: PromotionDiscountType;
  discount_value?: number;
  discount_percent: number;
  /**
   * How the admin expressed the discount when it was last saved. Recorded so
   * the form reopens on the model that was used rather than guessing from the
   * stored numbers; it changes no price. Absent on rows written before it
   * existed, which the form reads as "custom" when there is a discount and
   * "none" when there is not.
   */
  discount_mode?: ProductDiscountMode;
  images: string[];
  /** Pictures/videos per colour: lower-case colour name → entries (`lib/products/color-images.ts`). */
  color_images?: Record<string, string[] | string> | null;
  /** Variation shown first: { color?, size? } lower case (`lib/products/color-images.ts`). */
  default_variant?: { color?: string; size?: string } | null;
  colors: ProductColor[];
  sizes: ProductSize[];
  stock: number;
  rating: number;
  reviews_count: number;
  /**
   * Server-derived badge text, e.g. "15% OFF". Deprecated as an authoring
   * field: it used to be typed by hand, which let it disagree with the price
   * beside it -- a product at its full price could carry "SALE" and one 40%
   * under could carry nothing. It is now written from the discount on every
   * save and read only as a fallback for rows with no live badge.
   */
  badge?: string;
  /** Derived alongside `badge`; `'discount'` when a discount exists, else null. */
  badge_type?: "discount" | "new" | "festive" | "popular";
  is_featured?: boolean;
  specs?: Record<string, string>;
  /** Search text (`products.seo`, see lib/seo/product-seo.ts). Empty = built from the product. */
  seo?: import("@/lib/seo/product-seo").StoredSeo | null;
  /** Links and small uploaded clips (`products.videos`, see lib/media/video.ts). */
  videos?: import("@/lib/media/video").ProductVideo[];
  color_palette_ids?: string[];
  /**
   * Free merchandising tags, e.g. `["summer", "eid-collection"]`. Stored
   * verbatim, so compare case-insensitively rather than assuming normalised
   * text.
   */
  tags?: string[];
  /**
   * Unit acquisition cost. Absent means not recorded, which is distinct from
   * zero and must never be treated as free goods. Admin and reporting only:
   * this value must not reach a customer-facing price.
   */
  cost_price?: number | null;
  /** Publication state. Absent on rows written before it existed. */
  status?: ProductStatus;
  /**
   * Audience this product is sold to. Absent or null means not yet assigned,
   * which the admin filters treat as their own bucket rather than as "men".
   */
  gender?: ProductGender | null;
  /** The sport this product is for (`sports` table, 20261202100000). */
  sport_id?: string | null;
  created_at?: string;
  /**
   * Last write to the product row. Distinct from both `created_at` and
   * `published_at`: the admin list sorts on it and shows it in the table, since
   * "which of these did someone just fix" is the question a listing raises.
   */
  updated_at?: string;
  /**
   * When the product first went live. Distinct from `created_at`, which is
   * when the row was first typed in — a product drafted for a month and then
   * published is new on `published_at` and old on `created_at`.
   */
  published_at?: string | null;
  /**
   * When an admin retired the product. `null` is the normal state. A non-null
   * value means the row is kept for order history but is not buyable, so every
   * storefront read filters it out.
   */
  deleted_at?: string | null;
  /** Canonical option ids, when the product has a variant matrix. */
  color_ids?: string[];
  size_ids?: string[];
  variants?: ProductVariant[];
  promotion_ids?: string[];
  /** Admin product list only: pieces suppliers can still give (`stock` is ours). */
  supplier_stock?: number;
}

export type ProductStatus = "draft" | "published" | "archived";

/**
 * The audience a product is sold to.
 *
 * Distinct from the category, which records what the garment is: a Polo is a
 * Polo whether it is sold to men, women or kids. `null` on a Product means not
 * yet assigned, which is a real state for a newly authored product and is not
 * the same as any of the three. The database constrains the column to exactly
 * these values or NULL.
 */
export type ProductGender = "men" | "women" | "kids" | "unisex";

/** The audiences, for filter controls and option lists. "unisex" = everyone can use it (20261202100000). */
export const PRODUCT_GENDERS: ProductGender[] = ["men", "women", "kids", "unisex"];

/** Human labels. The stored value is always lower-case. */
export const PRODUCT_GENDER_LABELS: Record<ProductGender, string> = {
  men: "Men",
  women: "Women",
  kids: "Kids",
  unisex: "Unisex (everyone)",
};

export function isProductGender(value: unknown): value is ProductGender {
  return value === "men" || value === "women" || value === "kids" || value === "unisex";
}

/**
 * How an admin chose to express a product's discount.
 *
 * Three ways of saying the same thing -- a pair of prices to compare, a manual
 * amount or percentage, or an existing promotion -- plus the absence of one.
 * The mode is a record of the authoring, not a different kind of discount: all
 * four normalise to the same stored (regular_price, discount_type,
 * discount_value) triple, which is why the storefront has one pricing path
 * rather than three.
 */
export type ProductDiscountMode = "none" | "comparison" | "custom" | "promotion";

export function isProductDiscountMode(value: unknown): value is ProductDiscountMode {
  return (
    value === "none" || value === "comparison" || value === "custom" || value === "promotion"
  );
}

export interface CartItem {
  id: string;
  productId: string;
  slug: string;
  title: string;
  title_bn?: string | null;
  price: number;
  original_price: number;
  image: string;
  size: string;
  color: string;
  quantity: number;
  maxStock: number;
}

export interface Category {
  id: string;
  parent_id: string | null;
  slug: string;
  name: string;
  name_bn?: string | null;
  display_order?: number | null;
  children?: Category[];
  depth?: number;
}

export interface ColorPalette {
  id: string;
  name: string;
  hex: string;
  category_id: string | null;
  is_global: boolean;
  display_order: number;
  created_at?: string;
  updated_at?: string;
}

export type SizeRegionCode = "GLOBAL" | "BD" | "US";

export type SizeUnit = "cm" | "in";

export type SizeLabelStyle = "letter" | "numeric";

export interface SizeRegion {
  code: SizeRegionCode;
  name: string;
  unit: SizeUnit;
  label_style: SizeLabelStyle;
  display_order: number;
}

export interface SizeMeasurement {
  id: string;
  size_id: string;
  region_code: SizeRegionCode;
  category_id: string | null;
  label_override: string | null;
  measurements: Record<string, number>;
  display_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface SizeLabel {
  id: string;
  name: string;
  display_name: string;
  type: string;
  is_active: boolean;
  display_order: number;
  sort_key: number;
  fit_type?: string;
  created_at?: string;
  updated_at?: string;
}

/** A size label joined with its regional measurement rows. */
export interface SizeLabelWithMeasurements extends SizeLabel {
  measurements: SizeMeasurement[];
}

/** One resolved row for a shopper: canonical size + regional presentation. */
export interface ResolvedSize {
  size_id: string;
  canonical_label: string;
  label: string;
  region_code: SizeRegionCode;
  unit: SizeUnit;
  label_style: SizeLabelStyle;
  measurements: Record<string, number>;
  display_order: number;
  /** Which scope matched, for debugging: subcategory | category | region | fallback */
  matched_scope: "category" | "region" | "fallback";
  category_name?: string | null;
}

export interface ResolvedSizeChart {
  region: SizeRegion;
  sizes: ResolvedSize[];
}

export const MEASUREMENT_KEYS: Record<string, string[]> = {
  clothing: ["chest", "waist", "hip", "length", "shoulder", "sleeve", "neck"],
  footwear: ["foot_length", "eu", "uk", "us"],
};

export const DEFAULT_SIZE_REGION: SizeRegionCode = "BD";

export type PromotionDiscountType = "flat" | "percentage";

export type PromotionStatus = "draft" | "active" | "cancelled";

/** Which rule produced the final price. */
export type PriceSource = "promotion" | "markdown" | "none";

export interface Promotion {
  id: string;
  name: string;
  description: string | null;
  discount_type: PromotionDiscountType;
  discount_value: number;
  starts_at: string;
  ends_at: string;
  status: PromotionStatus;
  badge_label: string | null;
  /**
   * Visual style of this promotion's badge. This is where festive / new /
   * popular now live: a product's own badge is always the discount it actually
   * has, so a badge that is not a discount has to come from a promotion, which
   * is also the only thing that can honestly claim to be a seasonal or
   * "popular" signal. Absent on rows written before the column existed, which
   * the display layers read as a discount badge.
   */
  badge_type?: BadgeType | null;
  created_at?: string;
  updated_at?: string;
}

export interface PromotionWithProducts extends Promotion {
  product_ids: string[];
  product_count: number;
  /** Server-computed: is the promotion live right now? */
  is_live: boolean;
}

export interface EffectivePrice {
  product_id: string;
  regular_price: number;
  base_price: number;
  final_price: number;
  discount_type: PromotionDiscountType | string;
  discount_value: number;
  promotion_id: string | null;
  promotion_name: string | null;
  source: PriceSource;
}

export interface PricingQuoteLine extends EffectivePrice {
  quantity: number;
  line_total: number;
  line_base_total: number;
  line_discount_total: number;
}

export interface PricingQuote {
  lines: PricingQuoteLine[];
  subtotal: number;
  discount_total: number;
}

export interface OrderCustomerInfo {
  name: string;
  phone: string;
  email?: string;
  address: string;
  city: "dhaka" | "outside";
  notes?: string;
}

export interface Order {
  id: string;
  customer_name: string;
  customer_email?: string;
  customer_phone: string;
  delivery_address: string;
  city: string;
  subtotal: number;
  shipping_fee: number;
  total_amount: number;
  payment_method: "cod" | "bkash" | "nagad";
  status: "pending" | "processing" | "shipped" | "delivered" | "cancelled" | "returned";
  items: CartItem[];
  created_at: string;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancellation_id?: string | null;
}

// ==========================================================
// Payments — Separate from Orders
// An order can have MULTIPLE payment transactions (charge, refund,
// chargeback). Each row is one atomic transaction.
// ==========================================================

export type PaymentType = "charge" | "refund" | "chargeback";

/**
 * Why a payment row exists.
 *
 * `checkout` is the ordinary customer-initiated charge. The rest exist so a
 * payment can be recorded after the fact without being a fabricated checkout
 * row: a bKash collection taken over the phone, a manual cash-on-delivery
 * settlement, a correction, or a dispute outcome. Before this, there was no way
 * to attach a delayed payment except by inventing one.
 */
export type PaymentPurpose =
  | "checkout"
  | "retroactive"
  | "reconciliation"
  | "adjustment"
  | "dispute_resolution"
  | "cod_settlement";

export type PaymentStatus =
  | "initiated"
  | "successful"
  | "partially_refunded"
  | "failed"
  | "cancelled"
  | "refunded"
  | "charged_back";

export type PaymentProvider = "cod" | "bkash" | "nagad" | "stripe" | "paypal" | "univapayment";

export interface Payment {
  id: string;
  order_id: string;
  user_id: string | null;
  type: PaymentType;
  provider: PaymentProvider;
  provider_txn_id: string | null;
  amount: number;
  status: PaymentStatus;
  /** Why the row exists. Defaults to 'checkout'. */
  purpose?: PaymentPurpose;
  /** The charge this row gives money back to, when type is 'refund'. */
  refund_of_payment_id?: string | null;
  /** The admin who recorded the row; null when the customer initiated it. */
  recorded_by?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancellation_id?: string | null;
  payment_method_id?: string | null;
  /** Online gateway handling this payment (e.g. univapayment). */
  gateway?: string | null;
  gateway_payment_id?: string | null;
  /** Raw gateway status: initiated, pending, review, completed, rejected, expired, refunded. */
  gateway_status?: string | null;
  checkout_url?: string | null;
}

// ==========================================================
// Refunds — An order's refund is an aggregate, not a number
// item_total − deductions_total = refund_total, and the whole
// thing is bounded by what was actually paid.
// ==========================================================

export type RefundStatus =
  | "quoted"
  | "approved"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * Why a refund is smaller than the items returned.
 *
 * Each deduction is a row with an amount and a label, so "we refunded the item
 * minus the delivery charge" is auditable instead of being a smaller number
 * with no explanation attached.
 */
export type RefundDeductionKind =
  | "delivery_fee"
  | "restocking_fee"
  | "coupon_clawback"
  | "wear_and_tear"
  | "customer_request"
  | "shipping_difference";

export interface Refund {
  id: string;
  order_id: string;
  /** Set when the refund originated from a customer return request. */
  return_id: string | null;
  /** Set when it originated from an admin cancellation. */
  cancellation_id: string | null;
  /** The charge being given money back. */
  original_payment_id: string;
  user_id: string | null;
  status: RefundStatus;
  /** SUM(refund_items.line_total) */
  item_total: number;
  /** SUM(refund_deductions.amount) */
  deductions_total: number;
  /** item_total − deductions_total. Must equal what was paid out. */
  refund_total: number;
  provider: PaymentProvider;
  /** The wallet reference, for a bKash or Nagad refund. */
  transaction_ref: string | null;
  reason: string | null;
  notes: string | null;
  /** Admin who approved it. */
  approved_by: string | null;
  approved_at: string | null;
  /** Admin who executed it. */
  executed_by: string | null;
  executed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RefundItem {
  id: string;
  refund_id: string;
  /** The order line being refunded, so quantity and price have an anchor. */
  order_item_id: string;
  quantity: number;
  /** Per-unit amount refunded, which can be less than unit_price. */
  unit_refund: number;
  /** unit_refund × quantity */
  line_total: number;
  created_at: string;
}

export interface RefundDeduction {
  id: string;
  refund_id: string;
  kind: RefundDeductionKind;
  label: string;
  amount: number;
  notes: string | null;
  created_at: string;
}

// ==========================================================
// Order financials — derived, never stored
// ==========================================================

/**
 * The money position of an order, read from order_financials.
 *
 * Every figure is derived from the payments table. None of it is stored on
 * orders, because a stored copy is a second writer that no one notices is
 * wrong — and a wrong refundable balance is a real financial bug.
 */
export interface OrderFinancials {
  order_id: string;
  status: string;
  city: string;
  total_amount: number;
  subtotal: number;
  discount_total: number;
  shipping_fee: number;
  payment_method: string;
  created_at: string;
  /** Charges that actually settled. This is what refunds are checked against. */
  amount_paid: number;
  /** All charge rows, settled or not. */
  amount_charged: number;
  amount_refunded: number;
  amount_charged_back: number;
  /** Refunds in flight, reserving part of the balance. */
  refund_pending: number;
  /** amount_paid − refunds − chargebacks, clamped at zero. */
  refundable_balance: number;
  /** refundable_balance minus refunds in flight. */
  refundable_now: number;
  /** paid − refunded − charged back. Can go negative when over-refunded. */
  net_position: number;
  /** What the customer still owes. */
  outstanding_balance: number;
  /** True when refunds exceed what was collected. A fault, not a state. */
  is_over_refunded: boolean;
  charge_count: number;
  refund_count: number;
  paid_at: string | null;
  first_charged_at: string | null;
}

// ==========================================================
// Returns — Order-level return + item-level detail
// ==========================================================

export type ReturnStatus =
  | "requested"
  | "approved"
  | "received"
  | "completed"
  | "rejected";

export interface Return {
  id: string;
  order_id: string;
  user_id: string | null;
  reason: string | null;
  status: ReturnStatus;
  refund_amount: number;
  refund_payment_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancellation_id?: string | null;
}

export interface ReturnItem {
  id: string;
  return_id: string;
  order_item_id: string;
  quantity: number;
  condition_at_return: string | null;
  created_at: string;
}

// ==========================================================
// Payment Webhooks — Audit trail for future MFS gateway
// ==========================================================

export interface PaymentWebhook {
  id: string;
  provider: string;
  event_type: string;
  provider_event_id: string | null;
  payload: Record<string, unknown>;
  processed: boolean;
  processed_at: string | null;
  error: string | null;
  created_at: string;
}

// ==========================================================
// Cancellations — Admin-managed cancellation requests for
// orders, payments, and returns. Each cancellation can
// trigger a refund via refund_transactions.
// ==========================================================

export type CancellationType = "order" | "payment" | "return";
export type CancellationReasonCategory =
  | "changed_mind"
  | "wrong_item"
  | "damaged_item"
  | "not_as_described"
  | "delivery_delay"
  | "duplicate"
  | "billing_error"
  | "other";
export type CancellationStatus = "pending" | "approved" | "rejected" | "executed" | "cancelled";

export interface Cancellation {
  id: string;
  order_id: string;
  user_id: string | null;
  type: CancellationType;
  reason: string;
  reason_category: CancellationReasonCategory;
  status: CancellationStatus;
  refund_amount: number;
  refund_payment_id: string | null;
  notes: string | null;
  requested_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  executed_at: string | null;
  created_at: string;
  updated_at: string;
}

// ==========================================================
// Payment Methods — Catalog of supported payment methods
// ==========================================================

export type PaymentMethodCategory = "offline" | "online" | "wallet";

export interface PaymentMethod {
  id: string;
  code: string;
  display_name: string;
  category: PaymentMethodCategory;
  is_active: boolean;
  requires_confirmation: boolean;
  icon_url: string | null;
  instructions: string | null;
  created_at: string;
}

// ==========================================================
// Refund Transactions — admin detail for the refunds aggregate
// ==========================================================

/**
 * The status of a refund_transactions row.
 *
 * Renamed from RefundStatus, which the new refunds aggregate owns, because two
 * types describing different tables cannot share a name -- and because this is
 * the workflow state of the settlement, not of the refund itself.
 */
export type RefundTransactionStatus = "pending" | "processed" | "failed" | "cancelled";

export interface RefundTransaction {
  id: string;
  original_payment_id: string;
  cancellation_id: string | null;
  return_id: string | null;
  user_id: string | null;
  amount: number;
  payment_method: string;
  status: RefundTransactionStatus;
  /** The refunds row this row is the settlement detail for. */
  refund_id?: string | null;
  processed_at: string | null;
  processed_by: string | null;
  transaction_ref: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ==========================================================
// Coupons
//
// Mirrors the SQL contract in supabase/migrations/2026092615*.sql.
// A coupon is the second discount layer: it STACKS on the
// post-promotion price, where a promotion REPLACES the markdown.
// ==========================================================

export type CouponStatus = "draft" | "active" | "cancelled";
export type CouponDiscountType = "flat" | "percentage";
export type CouponAppliesTo = "order" | "products";

export interface UserGroup {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface UserGroupWithCount extends UserGroup {
  member_count: number;
}

/** A group plus the members currently in it, for the admin editor. */
export interface UserGroupDetail extends UserGroup {
  members: GroupMember[];
}

export interface GroupMember {
  user_id: string;
  email: string | null;
  full_name: string | null;
  assigned_at: string;
}

export interface Coupon {
  id: string;
  code: string;
  description: string | null;
  group_id: string | null;
  group_name?: string | null;
  applies_to: CouponAppliesTo;
  discount_type: CouponDiscountType;
  discount_value: number;
  minimum_order_value: number;
  max_uses: number | null;
  max_uses_per_user: number;
  starts_at: string;
  ends_at: string;
  status: CouponStatus;
  created_at?: string;
  updated_at?: string;
}

export interface CouponWithUsage extends Coupon {
  product_ids: string[];
  product_count: number;
  is_live: boolean;
  times_used: number;
}

/**
 * Why a coupon was refused. The server returns one of these as `reason`;
 * the client maps it to a message. `coupon_login_required` is the only one
 * that changes what the page should offer to do next.
 */
export type CouponRejection =
  | "coupon_empty"
  | "coupon_not_found"
  | "coupon_inactive"
  | "coupon_not_started"
  | "coupon_expired"
  | "coupon_login_required"
  | "coupon_wrong_group"
  | "coupon_used_up"
  | "coupon_user_limit_reached"
  | "coupon_min_order"
  | "coupon_no_eligible_products";

export interface CouponQuoteSuccess {
  valid: true;
  coupon_id: string;
  code: string;
  description: string | null;
  discount_type: CouponDiscountType;
  discount_value: number;
  discount_base: number;
  discount_amount: number;
  applies_to: CouponAppliesTo;
}

export interface CouponQuoteFailure {
  valid: false;
  reason: CouponRejection;
  /** Present on coupon_min_order so the UI can say how much more is needed. */
  minimum_order_value?: number;
  discount_base?: number;
}

export type CouponQuote = CouponQuoteSuccess | CouponQuoteFailure;

/** Shape posted to /api/checkout. */
export interface CheckoutItemPayload {
  product_id: string;
  variant_id: string;
  title: string;
  size: string;
  color: string;
  quantity: number;
  image?: string;
}

export interface CheckoutRequest {
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  delivery_address: string;
  city: string;
  /**
   * Still sent by the form, but the value is not used by the server: the
   * delivery charge is derived from the authoritative subtotal inside
   * create_order_with_reservations(). Kept on the shape so the form's own
   * quote of the number and the server's can be compared in a test.
   */
  shipping_fee: number;
  payment_method: "cod" | "bkash" | "nagad" | "univapayment";
  coupon_code?: string;
  /** Loyalty points to spend (signed-in owner of the phone only; checked by create_order_with_points). */
  points?: number;
  /** Delivery instructions for the rider. Stored on the order. */
  notes?: string;
  /**
   * The bKash or Nagad transaction reference, when the customer has chosen a
   * wallet payment. Recorded on the payments row so the store can reconcile
   * the payment against its merchant statement.
   */
  provider_txn_id?: string;
  items: CheckoutItemPayload[];
  /** Structured address (Phase 1). When present, the zone is derived from it. */
  division?: string;
  district?: string;
  thana?: string;
  /** House, road and area, without the thana and district. */
  address_line?: string;
  /** full: pay everything now; cod_advance: pay the delivery charge now; cod: pay on delivery. */
  payment_plan?: PaymentPlan;
  /** The browser's estimate of the total, used only for the advance check before the order exists. */
  expected_total?: number;
  turnstile_token?: string;
  device_id?: string;
  /** Lead row this checkout started as. */
  session_id?: string;
  attribution?: {
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_content?: string;
    utm_term?: string;
    fbclid?: string;
    landing_page?: string;
    referrer?: string;
  };
}

export type PaymentPlan = "full" | "cod_advance" | "cod";
export type ConfirmationStatus = "unconfirmed" | "needs_call" | "awaiting_payment" | "confirmed" | "rejected";

export interface CheckoutResponse {
  success: boolean;
  order_id: string;
  subtotal: number;
  discount_total: number;
  coupon_discount_total: number;
  coupon_code: string | null;
  shipping_fee: number;
  total_amount: number;
  /** Loyalty points spent on this order and the ৳ they took off. */
  points_used?: number;
  points_discount?: number;
  /** Online payment: where to send the customer to pay. */
  checkout_url?: string;
  /** Online payment: our payments.id for this attempt. */
  payment_id?: string;
  /** Online payment could not start; the order is saved anyway. */
  payment_error?: string;
  /** Set when the order was rejected; `order_id` is absent then. */
  error?: string;
  reason?: string;
  payment_plan?: PaymentPlan;
  advance_amount?: number;
  confirmation_status?: ConfirmationStatus;
}

// ==========================================================
// Product media
//
// product_images is the source of truth (one row per uploaded file).
// products.images is a projection the storefront reads, rebuilt by a
// database trigger on every write, so the two cannot drift.
// ==========================================================

export interface ProductImage {
  id: string;
  product_id: string;
  /** Object path inside the `product-images` bucket, e.g. "<productId>/<uuid>.webp". */
  storage_path: string;
  /** Public URL built by storage_public_url(). */
  url: string;
  alt_text: string | null;
  sort_order: number;
  is_primary: boolean;
  /** Local-only: set while an upload is in flight, for the progress UI. */
  uploading?: boolean;
  /** Local-only: upload failure message. */
  error?: string;
}

export type MediaUploadStatus = "idle" | "uploading" | "done" | "error";

export interface MediaUploadResult {
  uploaded: ProductImage[];
  failed: { name: string; reason: string }[];
}

/** Mirrors the bucket's allowed_mime_types and file_size_limit. */
export const MEDIA_ACCEPTED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const;

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_MAX_PER_PRODUCT = 12;

// ==========================================================
// Media library
//
// The library is a view, not a new source of truth: an item is a
// product_images row, and an attachment is a file staged before it
// belongs to a product. Both carry the same metadata, so the UI can
// treat them as one list with a flag rather than two grids.
// ==========================================================

export interface MediaFolder {
  id: string;
  name: string;
  parent_id: string | null;
}

/** A file in the library: either attached to a product or staged. */
export interface MediaItem {
  id: string;
  /** Absent for a staged file, which belongs to no product yet. */
  product_id?: string;
  storage_path: string;
  url: string;
  file_name: string;
  mime_type: string;
  byte_size: number;
  alt_text: string | null;
  folder_id: string | null;
  created_at?: string;
  /** Attached and referenced by its product's images array. */
  in_use?: boolean;
  is_primary?: boolean;
  sort_order?: number;
  /** Staged: uploaded but not yet attached to a product. */
  unattached?: boolean;
}

export interface MediaPage {
  items: MediaItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface MediaStats {
  total_bytes: number;
  file_count: number;
  product_count: number;
  unattached_count: number;
  without_alt: number;
  with_alt: number;
  by_mime: Record<string, number>;
  by_size: {
    under_100kb: number;
    under_500kb: number;
    under_1mb: number;
    over_1mb: number;
  };
  largest: MediaItem[];
}

export type MediaSort = "newest" | "oldest" | "name" | "size";

export interface MediaFilters {
  search: string;
  mime: string;
  folder: string;
  missingAlt: boolean;
  sort: MediaSort;
  offset: number;
  limit: number;
}
