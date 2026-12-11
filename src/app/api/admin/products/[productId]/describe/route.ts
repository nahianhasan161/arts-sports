import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { loadSeoInput } from "@/lib/seo/product-input";
import { isAiSeoConfigured, writeProductCopy } from "@/lib/seo/ai-writer";
import { AiLimitError } from "@/lib/ai/cloudflare";
import { sanitizeProductHtml } from "@/lib/admin/rich-text";

/**
 * POST { what?: "description" | "specs" | "both", note?, specs? } -> { html?, specs? }
 * Product description and/or specs written by the AI from the saved product's
 * main photo, its facts and what staff typed in the AI box (`note`). `specs`
 * = the rows in the form now (maybe unsaved). Nothing is saved: the form puts
 * the answer in the editor and staff save as usual. No body = description only.
 *
 * POST { save: true } -> { ok, skipped? }  Bulk "AI: description" on the
 * products list: description only, written and saved, and only when the
 * product has none (an existing one is never replaced from the list).
 */
type Params = { params: Promise<{ productId: string }> };

interface Body {
  what?: unknown;
  note?: unknown;
  specs?: unknown;
  save?: unknown;
}

/** True when a stored description has no words in it (empty editor = "<p></p>"). */
function isEmptyHtml(html: string | null | undefined): boolean {
  return !(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").trim();
}

export async function POST(request: Request, { params }: Params) {
  try {
    const { user } = await requirePermission("products.manage");
    const { productId } = await params;
    if (!isAiSeoConfigured()) {
      return NextResponse.json(
        { error: "The AI writer is off. Set CLOUDFLARE_AI_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN (or ANTHROPIC_API_KEY) to turn it on." },
        { status: 503 },
      );
    }
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Body;
    const save = body.save === true;
    const what = save ? "description" : body.what === "specs" || body.what === "both" ? body.what : "description";
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
    const currentSpecs = Array.isArray(body.specs)
      ? body.specs
          .filter((s): s is { key: string; value: string } =>
            Boolean(s) && typeof s.key === "string" && typeof s.value === "string",
          )
          .slice(0, 50)
          .map((s) => ({ key: s.key.slice(0, 80), value: s.value.slice(0, 200) }))
      : undefined;

    const db = getServiceSupabase(user);
    const input = await loadSeoInput(db, productId);
    if (!input) return NextResponse.json({ error: "Product not found" }, { status: 404 });
    if (save && !isEmptyHtml(input.product.description)) return NextResponse.json({ ok: true, skipped: "has_description" });
    const hasPhoto = Boolean(input.product.images?.some((u) => typeof u === "string" && u));
    if (!hasPhoto && !note) {
      return NextResponse.json(
        { error: save ? "No photo yet: add one, or open the product and write a few words in the AI box." : "Add a photo and save, or write a few words about the product in the AI box." },
        { status: 400 },
      );
    }
    let out;
    try {
      out = await writeProductCopy(input.product, input.ctx, {
        note,
        description: what !== "specs",
        specs: what !== "description",
        currentSpecs,
      });
    } catch (err) {
      if (err instanceof AiLimitError) return NextResponse.json({ error: err.message }, { status: 429 });
      throw err;
    }
    if (!out) return NextResponse.json({ error: "The AI could not write this one. Try again, or type the text." }, { status: 502 });
    if (save) {
      if (!out.html) return NextResponse.json({ error: "The AI could not write this one. Try again, or type the text." }, { status: 502 });
      // Only while still empty: staff may have typed one while the AI was writing.
      const before = input.product.description ?? null;
      const update = db.from("products").update({ description: sanitizeProductHtml(out.html) }).eq("id", productId);
      const { data: done, error } = await (before === null ? update.is("description", null) : update.eq("description", before)).select("id");
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      if (!done?.length) return NextResponse.json({ ok: true, skipped: "has_description" });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json(out);
  } catch (error) {
    return handleAdminError(error);
  }
}
