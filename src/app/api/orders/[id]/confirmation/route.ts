import { NextResponse } from "next/server";
import { loadConfirmation } from "@/lib/orders/confirmation";

/**
 * GET /api/orders/[id]/confirmation?payment=<id>
 * What the order confirmation page shows (PII-free: get_order_confirmation()
 * plus plan/points/payment state). The link is shareable, so nothing personal
 * is returned. Runs in the shop API Worker (workers/shop-api/).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-zA-Z-]{6,64}$/.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const payment = new URL(request.url).searchParams.get("payment") ?? undefined;
  const data = await loadConfirmation(id, payment);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
