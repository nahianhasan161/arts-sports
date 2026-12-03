import { NextResponse, type NextRequest } from "next/server";
import { proofBadges } from "@/lib/storefront/reads";

/**
 * GET /api/catalog/badges?ids=a,b,c
 * { [productId]: { bestseller, new } } computed from real sales and publish
 * dates. Products under the thresholds are simply absent.
 * The storefront now calls proofBadges() in the browser; this stays for old pages.
 */
export async function GET(request: NextRequest) {
  const ids = (request.nextUrl.searchParams.get("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return NextResponse.json(await proofBadges(ids), { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
}
