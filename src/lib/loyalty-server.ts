import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_LOYALTY_RULES, parseLoyaltyRules, type LoyaltyRules } from "@/lib/loyalty";

/** The live points rules; turned off when the points migration is not applied yet. */
export async function loadLoyaltyRules(db: SupabaseClient): Promise<LoyaltyRules> {
  const { data, error } = await db.rpc("loyalty_rules");
  if (error || !data) return { ...DEFAULT_LOYALTY_RULES, enabled: false };
  return parseLoyaltyRules(data);
}

export interface LoyaltyMove {
  id: string;
  points: number;
  balance_after: number;
  kind: "earn" | "redeem" | "reverse_earn" | "refund_redeem" | "adjust";
  source: "pos_sale" | "order" | "custom_order" | "manual";
  source_id: string | null;
  amount: number | null;
  note: string | null;
  created_at: string;
}

/** A customer's newest point moves (empty before the migration). */
export async function loyaltyMoves(db: SupabaseClient, customerId: string, limit = 50): Promise<LoyaltyMove[]> {
  const { data, error } = await db
    .from("loyalty_moves")
    .select("id, points, balance_after, kind, source, source_id, amount, note, created_at")
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []).map((m) => ({ ...m, amount: m.amount === null ? null : Number(m.amount) })) as LoyaltyMove[];
}
