import { NextResponse } from "next/server";
import { requireUser, handleAuthError } from "@/lib/admin/auth";
import { isServiceSupabaseConfigured, getServiceSupabase } from "@/lib/supabase/service";
import { loadLoyaltyRules, loyaltyMoves } from "@/lib/loyalty-server";

/**
 * GET /api/account/points — the signed-in customer's loyalty points:
 * { rules, balance, moves }. The customer row is the one linked to this
 * account (customers.user_id); none yet → balance 0.
 */
export async function GET() {
  let userId: string;
  try {
    userId = (await requireUser()).user.id;
  } catch (error) {
    return handleAuthError(error);
  }
  if (!isServiceSupabaseConfigured()) return NextResponse.json({ rules: null, balance: 0, moves: [] });

  const db = getServiceSupabase();
  const rules = await loadLoyaltyRules(db);
  const { data: customer } = await db.from("customers").select("id, phone, points_balance").eq("user_id", userId).maybeSingle();
  if (!customer || !rules.enabled) return NextResponse.json({ rules, balance: 0, phone: customer?.phone ?? null, moves: [] });
  return NextResponse.json({
    rules,
    phone: customer.phone,
    balance: Number(customer.points_balance ?? 0),
    moves: await loyaltyMoves(db, customer.id, 30),
  });
}
