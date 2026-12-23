import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { revalidatePath } from "next/cache";
import { salePrice } from "@/lib/pricing";
import { DHAKA_CITY_THANAS } from "@/lib/bd-geo";
import { CONTACT_DEFAULTS, localBdPhone } from "@/lib/store-contact";

/**
 * GET /api/admin/settings   PUT /api/admin/settings { key: value, ... }
 *
 * Shop settings staff can change: the website discount, delivery charges, free delivery, the
 * advance rule, risk bands, courier rules, the inside-Dhaka thana list and
 * the shop contact details (phone, email, address, map link: lib/store-contact.ts).
 * Only these keys; anything else in app_settings is left alone.
 */
type Rule =
  | { kind: "number"; min: number; max: number }
  | { kind: "courier" }
  | { kind: "thanas" }
  | { kind: "phone" | "email" | "url" | "text"; max: number };

const RULES: Record<string, Rule> = {
  delivery_fee_dhaka: { kind: "number", min: 0, max: 1000 },
  delivery_fee_outside: { kind: "number", min: 0, max: 2000 },
  // % off the shop price on the website only (SQL 20261224120000). 0 = off.
  online_discount_percent: { kind: "number", min: 0, max: 90 },
  free_delivery_over: { kind: "number", min: 0, max: 1_000_000 },
  cod_min_advance: { kind: "number", min: 0, max: 5000 },
  cod_high_value: { kind: "number", min: 0, max: 1_000_000 },
  risk_low_max: { kind: "number", min: 0, max: 100 },
  risk_high_min: { kind: "number", min: 0, max: 100 },
  courier_dhaka: { kind: "courier" },
  courier_outside: { kind: "courier" },
  dhaka_inside_thanas: { kind: "thanas" },
  loyalty_enabled: { kind: "number", min: 0, max: 1 },
  loyalty_points_per_100: { kind: "number", min: 0, max: 100 },
  loyalty_point_value: { kind: "number", min: 0, max: 100 },
  loyalty_min_redeem: { kind: "number", min: 1, max: 1_000_000 },
  loyalty_max_redeem_percent: { kind: "number", min: 0, max: 100 },
  // Shop contact. Empty = the built-in default.
  store_phone: { kind: "phone", max: 20 },
  store_whatsapp: { kind: "phone", max: 20 },
  store_email: { kind: "email", max: 120 },
  store_corporate_email: { kind: "email", max: 120 },
  store_address: { kind: "text", max: 300 },
  store_address_bn: { kind: "text", max: 300 },
  store_map_url: { kind: "url", max: 500 },
  store_facebook: { kind: "url", max: 300 },
  store_instagram: { kind: "url", max: 300 },
};

export async function GET() {
  try {
    const { supabase } = await requirePermission("settings.manage");
    const { data, error } = await supabase.from("app_settings").select("key, value").in("key", Object.keys(RULES));
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    // Per product, the website discount (%) at which it sells for what it cost us.
    const { data: products } = await supabase
      .from("products")
      .select("regular_price, discount_type, discount_value, cost_price")
      .neq("status", "archived")
      .gt("cost_price", 0);
    const costLimits = (products ?? []).flatMap((p) => {
      const shop = salePrice(Number(p.regular_price ?? 0), p.discount_type === "flat" ? "flat" : "percentage", Number(p.discount_value ?? 0));
      return shop > 0 ? [Math.max(0, Math.round((1 - Number(p.cost_price) / shop) * 1000) / 10)] : [];
    });
    return NextResponse.json({
      cost_limits: costLimits,
      settings: Object.fromEntries((data ?? []).map((r) => [r.key, r.value])),
      contact_defaults: CONTACT_DEFAULTS,
      default_dhaka_thanas: DHAKA_CITY_THANAS,
    });
  } catch (error) {
    return handleAdminError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase } = await requirePermission("settings.manage");
    const body = (await request.json()) as Record<string, unknown>;
    const rows: { key: string; value: string; updated_at: string }[] = [];

    for (const [key, raw] of Object.entries(body)) {
      const rule = RULES[key];
      if (!rule) continue;
      let value: string;
      if (rule.kind === "number") {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < rule.min || n > rule.max) {
          return NextResponse.json({ error: `${key} must be between ${rule.min} and ${rule.max}` }, { status: 400 });
        }
        value = String(n);
      } else if (rule.kind === "courier") {
        if (raw !== "steadfast" && raw !== "pathao") {
          return NextResponse.json({ error: `${key} must be steadfast or pathao` }, { status: 400 });
        }
        value = raw;
      } else if (rule.kind !== "thanas") {
        const text = typeof raw === "string" ? raw.trim() : "";
        if (text.length > rule.max) {
          return NextResponse.json({ error: `${key} is too long (most ${rule.max} characters)` }, { status: 400 });
        }
        if (text && rule.kind === "phone" && !localBdPhone(text)) {
          return NextResponse.json({ error: `${key}: enter a Bangladeshi mobile number like 01911904618` }, { status: 400 });
        }
        if (text && rule.kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
          return NextResponse.json({ error: `${key}: not an email address` }, { status: 400 });
        }
        if (text && rule.kind === "url" && !/^https:\/\/\S+$/.test(text)) {
          return NextResponse.json({ error: `${key}: the link must start with https://` }, { status: 400 });
        }
        value = rule.kind === "phone" && text ? (localBdPhone(text) as string) : text;
      } else {
        const list = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
        value = list.length ? JSON.stringify(list.map((x) => x.trim())) : "";
      }
      rows.push({ key, value, updated_at: new Date().toISOString() });
    }

    const low = Number(body.risk_low_max ?? NaN);
    const high = Number(body.risk_high_min ?? NaN);
    if (Number.isFinite(low) && Number.isFinite(high) && low >= high) {
      return NextResponse.json({ error: "The low-risk limit must be below the high-risk limit" }, { status: 400 });
    }
    if (rows.length === 0) return NextResponse.json({ error: "Nothing to save" }, { status: 400 });

    const { error } = await supabase.from("app_settings").upsert(rows, { onConflict: "key" });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    // Contact details are in every page's header/footer.
    if (rows.some((r) => r.key.startsWith("store_"))) revalidatePath("/", "layout");
    return NextResponse.json({ saved: rows.length });
  } catch (error) {
    return handleAdminError(error);
  }
}
