import { NextRequest, NextResponse } from "next/server";
import { sizeChart } from "@/lib/storefront/reads";

/**
 * Public regional size chart. No admin auth: the storefront size guide needs it.
 * GET /api/sizes?region=BD&category_id=<id>&sub_category_id=<id>&type=clothing
 * The size guide now calls sizeChart() in the browser; this stays for other callers.
 */
export async function GET(request: NextRequest) {
  const p = new URL(request.url).searchParams;
  try {
    const data = await sizeChart({
      region: p.get("region"),
      categoryId: p.get("category_id"),
      subCategoryId: p.get("sub_category_id"),
      type: p.get("type"),
    });
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Internal server error" }, { status: 500 });
  }
}
