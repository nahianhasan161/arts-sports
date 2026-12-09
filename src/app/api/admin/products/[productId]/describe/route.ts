import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { loadSeoInput } from "@/lib/seo/product-input";
import { isAiSeoConfigured, writeProductDescription } from "@/lib/seo/ai-writer";
import { AiLimitError } from "@/lib/ai/cloudflare";

/**
 * POST -> { html }  A product description written by the AI from the saved
 * product's main photo and facts (the description tab's "Write from photo").
 * Nothing is saved: the form puts it in the editor and staff save as usual.
 */
type Params = { params: Promise<{ productId: string }> };

export async function POST(_request: Request, { params }: Params) {
  try {
    const { user } = await requirePermission("products.manage");
    const { productId } = await params;
    if (!isAiSeoConfigured()) {
      return NextResponse.json(
        { error: "The AI writer is off. Set CLOUDFLARE_AI_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN (or ANTHROPIC_API_KEY) to turn it on." },
        { status: 503 },
      );
    }
    const input = await loadSeoInput(getServiceSupabase(user), productId);
    if (!input) return NextResponse.json({ error: "Product not found" }, { status: 404 });
    if (!input.product.images?.some((u) => typeof u === "string" && u)) {
      return NextResponse.json({ error: "Add a photo and save first: the AI writes from the main photo." }, { status: 400 });
    }
    let html: string | null;
    try {
      html = await writeProductDescription(input.product, input.ctx);
    } catch (err) {
      if (err instanceof AiLimitError) return NextResponse.json({ error: err.message }, { status: 429 });
      throw err;
    }
    if (!html) return NextResponse.json({ error: "The AI could not write this one. Try again, or type the text." }, { status: 502 });
    return NextResponse.json({ html });
  } catch (error) {
    return handleAdminError(error);
  }
}
