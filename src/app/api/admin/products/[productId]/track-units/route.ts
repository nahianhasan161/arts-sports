import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { bad, failed } from "@/lib/pos/http";
import { explainPosError } from "@/lib/pos/server";

/**
 * GET  -> { track_units }
 * POST { on: boolean } -> { track_units, made }
 * Number every piece of this product (each gets its own label and history).
 * Turning it on numbers the pieces already in stock (`made`); print their
 * labels from Stock → Labels. SQL product_set_track_units (20261129100000).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ productId: string }> }) {
  try {
    const { user } = await requirePermission("products.manage");
    const { productId } = await params;
    const { data, error } = await getServiceSupabase(user).from("products").select("track_units").eq("id", productId).maybeSingle();
    if (error) return NextResponse.json({ track_units: false, ready: false });
    return NextResponse.json({ track_units: data?.track_units === true, ready: true });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ productId: string }> }) {
  try {
    const { user } = await requirePermission("products.manage");
    const { productId } = await params;
    const b = (await request.json().catch(() => ({}))) as { on?: unknown };
    if (typeof b.on !== "boolean") return bad("Say on or off");
    const { data, error } = await getServiceSupabase(user).rpc("product_set_track_units", { p_product: productId, p_on: b.on, p_actor: user.id });
    if (error) return bad(explainPosError(error.message), 400);
    return NextResponse.json({ track_units: b.on, made: Number(data) || 0 });
  } catch (error) {
    return failed(error);
  }
}
