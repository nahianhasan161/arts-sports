import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";

/**
 * GET  /api/admin/sports                 { sports: [{ id, slug, name_en, name_bn }], ready }
 * POST /api/admin/sports { name, name_bn? }  -> { id }  (a name that exists is returned, not doubled)
 * The sport a product is for (product form "Sport" dropdown). Table `sports`,
 * SQL 20261202100000; before it: { sports: [], ready: false }.
 */
const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

export async function GET() {
  try {
    const { user } = await requirePermission("products.manage");
    const { data, error } = await getServiceSupabase(user)
      .from("sports")
      .select("id, slug, name_en, name_bn, display_order")
      .eq("is_active", true)
      .order("display_order")
      .order("name_en");
    if (error) return NextResponse.json({ sports: [], ready: false });
    return NextResponse.json({ sports: data ?? [], ready: true });
  } catch (error) {
    return handleAdminError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requirePermission("products.manage");
    const b = (await request.json().catch(() => ({}))) as { name?: unknown; name_bn?: unknown };
    const name = String(b.name ?? "").trim().slice(0, 60);
    const nameBn = String(b.name_bn ?? "").trim().slice(0, 60) || null;
    if (!name) return NextResponse.json({ error: "Type a sport name" }, { status: 400 });
    const db = getServiceSupabase(user);

    const { data: list, error: listError } = await db.from("sports").select("id, slug, name_en, name_bn, display_order, is_active");
    if (listError) return NextResponse.json({ error: "The sports list is not set up yet (database update 20261202100000)." }, { status: 503 });
    const same = (list ?? []).find((s) => s.name_en.trim().toLowerCase() === name.toLowerCase() || (s.name_bn && s.name_bn.trim() === name));
    if (same) {
      if (!same.is_active) await db.from("sports").update({ is_active: true }).eq("id", same.id);
      return NextResponse.json({ id: same.id });
    }

    const taken = new Set((list ?? []).map((s) => s.slug));
    let slug = slugOf(name) || `sport-${Math.random().toString(36).slice(2, 6)}`;
    while (taken.has(slug)) slug = `${slug}-${Math.random().toString(36).slice(2, 4)}`;
    const order = Math.max(0, ...(list ?? []).map((s) => Number(s.display_order) || 0)) + 10;
    // A Bangla name typed in the box is kept as the Bangla name too.
    const bn = nameBn ?? (/[ঀ-৿]/.test(name) ? name : null);
    const { data, error } = await db.from("sports").insert({ slug, name_en: name, name_bn: bn, display_order: order }).select("id").single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ id: data.id });
  } catch (error) {
    return handleAdminError(error);
  }
}
