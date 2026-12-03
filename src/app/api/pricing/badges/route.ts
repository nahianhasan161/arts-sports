import { NextRequest, NextResponse } from "next/server";
import { liveBadges } from "@/lib/storefront/reads";

/**
 * Live promotion badge + effective price for the given products.
 * GET /api/pricing/badges?product_ids=a,b,c → { data: { [id]: LiveBadge } }
 * The storefront now calls liveBadges() in the browser; this stays for old pages.
 */
export async function GET(request: NextRequest) {
  const ids = (new URL(request.url).searchParams.get("product_ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  try {
    return NextResponse.json({ data: await liveBadges(ids) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Internal server error" }, { status: 500 });
  }
}
