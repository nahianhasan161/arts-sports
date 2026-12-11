import { NextRequest, NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/tracking/capi";
import { browserIds, sendServerEvent } from "@/lib/tracking/server";
import { verifyTurnstile } from "@/lib/turnstile";
import { normalizeBdPhone } from "@/lib/phone";
import { resolveLocale, LOCALE_COOKIE } from "@/i18n";
import { getServiceSupabase, isServiceSupabaseConfigured } from "@/lib/supabase/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { estimate, parseLogoType } from "@/lib/custom-jersey/pricing";
import { isDesignPath, isPreviewPath } from "@/lib/custom-jersey/files";
import { explainDbError, loadConfig, notifyCustomOrder, findOrder } from "@/lib/custom-jersey/server";
import { MAX_ROSTER, cleanRosterRow } from "@/lib/custom-jersey/roster";
import { PATTERNS, SPORTS, type Collar, type RosterRow, type Sleeve, type UploadedFile } from "@/lib/custom-jersey/types";

/**
 * POST /api/custom-jersey/orders   submit a custom jersey request
 * GET  /api/custom-jersey/orders   the signed-in customer's own requests
 *
 * No account is needed to submit: the phone number identifies the customer,
 * as at checkout, and the response carries the private link to the order.
 * The estimate is worked out again here from the stored price table.
 */

async function sessionUser(): Promise<{ id: string; email?: string } | null> {
  try {
    const cookieStore = await cookies();
    const supabase = createSupabaseServerClient({ getAll: () => cookieStore.getAll(), setAll: () => {} });
    if (!supabase) return null;
    const { data } = await supabase.auth.getUser();
    return data.user ? { id: data.user.id, email: data.user.email ?? undefined } : null;
  } catch {
    return null;
  }
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(request: NextRequest) {
  const limit = checkRateLimit(request, "customSubmit");
  if (!limit.allowed) return NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  if (!isServiceSupabaseConfigured()) return bad("Custom orders are not available right now", 503);

  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return bad("Invalid request");
  }

  const ip = clientIp(request.headers);
  if ((await verifyTurnstile(text(b.turnstile_token, 4000) || null, ip)) === "failed") {
    return bad("Security check failed. Reload the page and try again.", 403);
  }

  const name = text(b.customer_name, 120);
  const phone = normalizeBdPhone(text(b.customer_phone, 30));
  const email = text(b.customer_email, 200) || null;
  if (name.length < 2) return bad("Please give your name");
  if (!phone) return bad("Please give a valid mobile number (01XXXXXXXXX)");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad("That email address does not look right");

  const source = b.source === "template" ? "template" : "upload";
  const sport = SPORTS.find((s) => s === b.sport);
  if (!sport) return bad("Choose a sport");
  const sleeve: Sleeve = b.sleeve === "full" ? "full" : "short";
  const collar: Collar = b.collar === "v" || b.collar === "polo" ? b.collar : "round";

  let config;
  try {
    config = await loadConfig();
  } catch (err) {
    return bad(err instanceof Error ? err.message : "Could not load prices", 503);
  }
  const fabric = config.fabrics.find((f) => f.id === b.fabric_id);
  if (!fabric) return bad("Choose a fabric");

  // Files: only paths this site generated are accepted. A pick from our design gallery
  // sends only its id; the picture is read from custom_gallery (published rows only).
  const picked = (Array.isArray(b.files) ? b.files.slice(0, 10) : []) as Partial<UploadedFile>[];
  const designIds = [...new Set(picked.map((f) => f.design_id).filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))];
  const designImages = new Map<string, { title: string; image: string }>();
  if (designIds.length) {
    const { data } = await getServiceSupabase().from("custom_gallery").select("id, title, caption, image_url").eq("is_published", true).in("id", designIds);
    for (const d of data ?? []) {
      const image = typeof d.image_url === "string" ? d.image_url : "";
      if (/^https:\/\//.test(image)) designImages.set(d.id as string, { title: String(d.title ?? d.caption ?? ""), image });
    }
  }
  const files: UploadedFile[] = [];
  for (const file of picked) {
    if (typeof file.design_id === "string") {
      const picture = designImages.get(file.design_id);
      if (picture) files.push({ path: picture.image, name: picture.title.slice(0, 120) || "design", mime: "image/*", size: 0, kind: "reference", design_id: file.design_id, note: text(file.note, 200) || undefined });
      continue;
    }
    if (!isDesignPath(file.path)) continue;
    files.push({
      path: file.path,
      name: text(file.name, 120) || "file",
      mime: text(file.mime, 80),
      size: Number(file.size) || 0,
      kind: file.kind === "reference" ? "reference" : "design",
      note: text(file.note, 200) || undefined,
    });
  }
  const notes = text(b.notes, 4000) || null;

  let templateId: string | null = null;
  let design: Record<string, unknown> = {};
  if (source === "template") {
    const template = config.templates.find((t) => t.id === b.template_id);
    if (!template) return bad("Choose a design");
    templateId = template.id;
    const d = (b.design ?? {}) as Record<string, unknown>;
    const colors = (Array.isArray(d.colors) ? d.colors : []).filter((c): c is string => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 3);
    design = {
      pattern: PATTERNS.includes(template.pattern) ? template.pattern : "plain",
      colors: colors.length === 3 ? colors : template.default_colors,
      team_name: text(d.team_name, 24),
      name: text(d.name, 14),
      number: text(d.number, 3),
      logo_path: isPreviewPath(d.logo_path) ? d.logo_path : null,
      preview_path: isPreviewPath(d.preview_path) ? d.preview_path : null,
    };
  } else if (files.length === 0 && !notes) {
    return bad("Upload your design, or describe what you want");
  }

  const roster: RosterRow[] = [];
  for (const r of Array.isArray(b.roster) ? b.roster.slice(0, MAX_ROSTER) : []) {
    const row = cleanRosterRow(r, sleeve);
    if (row) roster.push(row);
  }

  const quantity = roster.length || Math.floor(Number(b.quantity));
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 2000) return bad("Quantity must be between 1 and 2000");

  const neededBy = /^\d{4}-\d{2}-\d{2}$/.test(text(b.needed_by, 10)) ? text(b.needed_by, 10) : null;
  const withNames = b.with_names === true;
  const withNumbers = b.with_numbers === true;
  // How the logo is made; a form from before logo types sends only with_logo (counted as printed).
  const logoType = parseLogoType(b.logo_type) ?? (b.with_logo === true ? "print" : null);
  const result = estimate(
    {
      fabricPrice: fabric.price_per_piece, fabricTiers: fabric.price_tiers,
      quantity,
      sleeve,
      collar,
      withShorts: b.with_shorts === true,
      withNames,
      withNumbers,
      logoType,
      roster: roster.length ? roster : undefined,
      neededBy,
    },
    config.pricing
  );
  if (result.tooSoon) return bad(`We cannot make it that fast. The earliest is ${config.pricing.rush.min_days} days from today.`);

  const pickup = b.delivery_method === "pickup";
  const zone = pickup ? null : b.delivery_zone === "dhaka" ? "dhaka" : "outside";
  const address = pickup ? null : text(b.delivery_address, 500);
  if (!pickup && (address ?? "").length < 5) return bad("Please give the delivery address");

  const user = await sessionUser();
  const cookieStore = await cookies();
  const locale = resolveLocale(b.locale ?? cookieStore.get(LOCALE_COOKIE)?.value);

  const db = getServiceSupabase();
  // Filled in at the shop counter by staff (roadmap 4.3): the order belongs
  // to the customer's phone number, not to the cashier's account.
  let channel: "online" | "shop" = "online";
  if (b.channel === "shop" && user) {
    const { data: allowed } = await db.rpc("has_permission", { p_code: "pos.use", p_user_id: user.id });
    if (allowed === true) channel = "shop";
  }
  const owner = channel === "shop" ? null : user;
  const { data: customerId } = await db.rpc("upsert_customer", {
    p_phone: phone,
    p_name: name,
    p_email: email,
    p_user_id: owner?.id ?? null,
    p_channel: channel,
  });

  const { data: created, error } = await db
    .from("custom_orders")
    .insert({
      user_id: owner?.id ?? null,
      channel,
      customer_id: typeof customerId === "string" ? customerId : null,
      customer_name: name,
      customer_phone: phone,
      customer_email: email ?? owner?.email ?? null,
      locale,
      source,
      sport,
      template_id: templateId,
      design,
      files,
      notes,
      fabric_id: fabric.id,
      fabric_name: fabric.name_en,
      sleeve,
      collar,
      with_shorts: b.with_shorts === true,
      with_names: withNames,
      with_numbers: withNumbers,
      with_logo: Boolean(logoType),
      quantity: result.quantity,
      needed_by: neededBy,
      is_rush: result.isRush,
      delivery_method: pickup ? "pickup" : "delivery",
      delivery_zone: zone,
      delivery_address: address,
      delivery_charge: pickup ? 0 : zone === "dhaka" ? config.delivery.dhaka : config.delivery.outside,
      estimated_price: result.total,
      estimate_breakdown: { ...result, fabric_price: fabric.price_per_piece, fabric_tiers: fabric.price_tiers ?? [] },
    })
    .select("id")
    .single();
  if (error || !created) return bad(explainDbError(error?.message ?? "Could not save the request"), 500);

  if (roster.length) {
    const { error: rosterError } = await db
      .from("custom_order_roster")
      .insert(roster.map((r, position) => ({ custom_order_id: created.id, position, ...r, player_name: r.player_name || null, player_number: r.player_number || null })));
    if (rosterError) console.error("Could not save the roster:", rosterError.message);
  }
  await db.from("custom_order_events").insert({ custom_order_id: created.id, to_status: "submitted", actor: "customer", actor_id: user?.id ?? null });

  const order = await findOrder({ id: created.id });
  if (!order) return bad("Could not load the saved request", 500);
  await notifyCustomOrder(order, "custom_submitted");

  // The request is a Lead for the ad platforms; the form sends the browser half
  // with the same id. Not for orders staff take at the counter.
  let leadEventId: string | undefined;
  if (channel === "online") {
    leadEventId = `lead-${order.order_number}`;
    const ids = { ...browserIds(request.headers), device_id: text(b.device_id, 64).replace(/[^a-zA-Z0-9-]/g, "") || null };
    // For the Purchase event of a later online payment. Before migration 20261211150000 there is no such column.
    const { error: idsError } = await db.from("custom_orders").update({ tracking: ids }).eq("id", order.id);
    if (idsError && !/tracking/.test(idsError.message)) console.error("Custom order tracking ids not saved:", idsError.message);
    const lead = {
      name: "Lead" as const,
      eventId: leadEventId,
      value: result.total,
      items: [],
      orderId: order.order_number,
      contentName: "Custom jersey",
      user: { phone, email: order.customer_email, name },
      ids,
    };
    after(() => sendServerEvent(lead));
  }

  return NextResponse.json({ order_number: order.order_number, token: order.access_token, estimated_price: result.total, lead_event_id: leadEventId });
}

export async function GET() {
  const user = await sessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!isServiceSupabaseConfigured()) return NextResponse.json({ orders: [] });
  const { data, error } = await getServiceSupabase()
    .from("custom_orders")
    .select("order_number, access_token, status, sport, quantity, estimated_price, final_price, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);
  // Before the migration is applied there is simply nothing to list.
  if (error) return NextResponse.json({ orders: [] });
  return NextResponse.json({ orders: data ?? [] });
}
