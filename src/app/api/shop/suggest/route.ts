import { NextResponse } from "next/server";
import { suggestProducts } from "@/lib/storefront/reads";

/**
 * What the header search shows while a shopper types. Public, cached briefly.
 * The header now calls suggestProducts() in the browser; this stays for old pages.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json(await suggestProducts(q), { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
}
