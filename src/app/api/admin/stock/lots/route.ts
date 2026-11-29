import { NextResponse } from "next/server";
import { requireAnyPermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { failed } from "@/lib/pos/http";
import { missingFunction } from "@/lib/pos/lots";
import { lotsForLabels, purchaseLabels } from "@/lib/pos/trace";

/**
 * GET /api/admin/stock/lots?receipt_id=<purchase>  one purchase's lots for its label sheet
 * GET /api/admin/stock/lots?variant_ids=a,b&showroom_id=
 * Lots that still have stock and numbered pieces in stock, for printing lot /
 * piece labels. Before the lots migration: { lots: [], units: [], ready: false }.
 */
export async function GET(request: Request) {
  try {
    const { user } = await requireAnyPermission("inventory.manage", "products.manage", "pos.manage");
    const url = new URL(request.url);
    const ids = (url.searchParams.get("variant_ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 200);
    const showroom = url.searchParams.get("showroom_id");
    const receipt = url.searchParams.get("receipt_id");
    try {
      if (receipt) return NextResponse.json({ ...(await purchaseLabels(getServiceSupabase(user), receipt)), ready: true }, { headers: { "Cache-Control": "no-store" } });
      const out = await lotsForLabels(getServiceSupabase(user), ids, showroom);
      return NextResponse.json({ ...out, ready: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof Error && (missingFunction(error.message) || /Lot tracking is not set up/.test(error.message))) {
        return NextResponse.json({ lots: [], units: [], ready: false });
      }
      throw error;
    }
  } catch (error) {
    return failed(error);
  }
}
