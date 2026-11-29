/**
 * Loyalty points (Phase 5). The rules and every balance change live in SQL
 * (`20261129120000_loyalty_points.sql`): `loyalty_rules()`, `loyalty_move()`,
 * `loyalty_redeem_value()`. This file only mirrors the rules for display, so a
 * screen can say "you can use up to N points"; the database decides.
 */

export interface LoyaltyRules {
  enabled: boolean;
  /** Points per ৳100 paid (delivery not counted). */
  points_per_100: number;
  /** ৳ off per point. */
  point_value: number;
  /** Fewest points that can be spent at once. */
  min_redeem: number;
  /** Most of a bill (goods only) that points can pay. */
  max_redeem_percent: number;
}

export const DEFAULT_LOYALTY_RULES: LoyaltyRules = {
  enabled: true,
  points_per_100: 1,
  point_value: 1,
  min_redeem: 100,
  max_redeem_percent: 20,
};

export function parseLoyaltyRules(raw: unknown): LoyaltyRules {
  const r = (raw ?? {}) as Partial<Record<keyof LoyaltyRules, unknown>>;
  const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    enabled: r.enabled === undefined ? DEFAULT_LOYALTY_RULES.enabled : r.enabled === true || r.enabled === "true",
    points_per_100: num(r.points_per_100, DEFAULT_LOYALTY_RULES.points_per_100),
    point_value: num(r.point_value, DEFAULT_LOYALTY_RULES.point_value),
    min_redeem: num(r.min_redeem, DEFAULT_LOYALTY_RULES.min_redeem),
    max_redeem_percent: num(r.max_redeem_percent, DEFAULT_LOYALTY_RULES.max_redeem_percent),
  };
}

/** Points earned on an amount paid (same rounding as `loyalty_points_for`). */
export function pointsFor(amount: number, rules: LoyaltyRules): number {
  if (!rules.enabled || !(amount > 0)) return 0;
  return Math.floor((amount * rules.points_per_100) / 100);
}

/** Most points usable on a bill of `bill` ৳ (goods only) with `balance` points; 0 when below the minimum. */
export function maxRedeemable(bill: number, balance: number, rules: LoyaltyRules): number {
  if (!rules.enabled || !(rules.point_value > 0)) return 0;
  const byBill = Math.floor((Math.max(0, bill) * rules.max_redeem_percent) / 100 / rules.point_value);
  const most = Math.min(Math.max(0, Math.floor(balance)), byBill);
  return most >= rules.min_redeem ? most : 0;
}

export function pointsValue(points: number, rules: LoyaltyRules): number {
  return Math.round(points * rules.point_value * 100) / 100;
}

/** Error codes raised by the points functions, as a line for staff or customers. */
export function explainPointsError(message: string): string | null {
  const [code, detail] = message.split(":").map((s) => s.trim());
  switch (code) {
    case "points_off":
      return "Points are turned off right now.";
    case "points_min":
      return `At least ${detail} points are needed to use them.`;
    case "points_over_balance":
      return `Only ${detail} points are available.`;
    case "points_over_limit":
      return `At most ${detail} points can be used on this bill.`;
    case "points_need_customer":
      return "Add the customer's mobile number to use points.";
    case "points_login_required":
      return "Sign in to use your points.";
    case "points_not_yours":
      return "Points can only be used from the account that owns this mobile number.";
    case "points_more_than_due":
      return `Points can't be more than what is left to pay (৳${detail}).`;
    case "invalid_points":
      return "Enter the number of points.";
    default:
      return null;
  }
}

/** True when the error says the points migration is not applied yet. */
export function pointsNotSetUp(message: string): boolean {
  return /does not exist|schema cache|Could not find/i.test(message) && /points|loyalty/.test(message);
}

export const POINTS_NOT_SET_UP = "Points are not set up yet: the migration 20261129120000_loyalty_points.sql has not been applied.";
