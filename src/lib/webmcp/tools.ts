import { ok, fail, type WebMcpTool } from "./api";
import { SITE_NOTE, bool, day, guarded, num, slugOf, str, url } from "./helpers";
import { cartTools } from "./cart-tools";
import type { StoreContact } from "@/lib/store-contact";

/**
 * The WebMCP tools of the storefront. This file: the read-only ones (phase 1,
 * look things up). cart-tools.ts: cart and checkout form (phase 2). Placing
 * an order always stays a click by the shopper.
 *
 * Every tool runs in the shopper's tab with the same reads the pages use:
 * Supabase with the public key (RLS as anon), the saved
 * /api/custom-jersey/config file, and /api/track on the shop API Worker. None
 * reaches the Next.js Worker (Workers Free, 10 ms CPU). Prices here are what
 * the site shows; checkout and the order APIs decide the real amount as always.
 *
 * Loaded only when the browser has WebMCP (components/seo/WebMcp.tsx), so other
 * shoppers download none of this.
 */

const ONLINE_PAYMENT = process.env.NEXT_PUBLIC_UNIVAPAYMENT_ENABLED === "true";

const searchProducts: WebMcpTool = {
  name: "search_products",
  description: `Search the ${SITE_NOTE} Finds ready-made products (jerseys, boots, balls, accessories...) by name, team, sport, category or tag, in English or Bangla. Returns name, price, stock and a link. For a team's own custom-made jerseys use estimate_custom_jersey instead.`,
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "What the shopper wants, e.g. 'argentina jersey', 'football boots', 'জার্সি'." },
      max_price: { type: "number", description: "Optional: only products at or under this price (BDT)." },
      limit: { type: "integer", minimum: 1, maximum: 20, description: "How many results (default 8)." },
    },
    required: ["query"],
  },
  annotations: { readOnlyHint: true },
  execute: (input) =>
    guarded(async () => {
      const query = str(input.query, 100);
      if (query.length < 2) return fail("Give at least two letters to search for.");
      const maxPrice = num(input.max_price);
      const limit = Math.min(20, Math.max(1, Math.floor(num(input.limit) ?? 8)));
      const [{ searchProductIds }, { getPublicSupabase }, { liveBadges }] = await Promise.all([
        import("@/lib/services/search"),
        import("@/lib/supabase/public"),
        import("@/lib/storefront/reads"),
      ]);
      const ids = await searchProductIds(query);
      const db = getPublicSupabase();
      if (!db || ids.length === 0) return ok({ query, total: 0, products: [], tip: `Nothing found. Try other words or browse ${url("/shop")}.` });
      const top = ids.slice(0, maxPrice !== null ? 60 : limit);
      const { onlineStockOf } = await import("@/lib/services/online-stock");
      const [{ data, error }, promos, online] = await Promise.all([
        db.from("products").select("id, slug, title, title_bn, category, price, original_price, stock").in("id", top),
        liveBadges(top).catch(() => ({}) as Awaited<ReturnType<typeof liveBadges>>),
        onlineStockOf(db, top),
      ]);
      if (error) throw new Error(error.message);
      const byId = new Map((data ?? []).map((p) => [p.id as string, p]));
      const products = top
        .map((id) => byId.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .map((p) => {
          const promo = promos[p.id as string];
          const price = promo ? promo.final_price : Number(p.price);
          const was = promo ? promo.base_price : Number(p.original_price) || null;
          return {
            name: p.title as string,
            name_bn: (p.title_bn as string | null) ?? null,
            category: p.category as string,
            price_bdt: price,
            ...(was && was > price ? { regular_price_bdt: was } : {}),
            ...(promo?.badge_label ? { offer: promo.badge_label } : {}),
            in_stock: (online.get(p.id as string) ?? Number(p.stock)) > 0,
            slug: p.slug as string,
            url: url(`/products/${p.slug}`),
          };
        })
        .filter((p) => maxPrice === null || p.price_bdt <= maxPrice)
        .slice(0, limit);
      return ok({ query, total: ids.length, products, tip: "Call get_product_details with a slug for sizes, colours and stock." });
    }),
};

const productDetails: WebMcpTool = {
  name: "get_product_details",
  description: `Full details of one product of ${SITE_NOTE} Live price, offer, description, colours, sizes with stock, specs and rating. Takes the slug from search_products, or the product page link.`,
  inputSchema: {
    type: "object",
    properties: {
      product: { type: "string", description: "The product's slug (e.g. 'argentina-home-jersey-2026') or its page link." },
    },
    required: ["product"],
  },
  annotations: { readOnlyHint: true },
  execute: (input) =>
    guarded(async () => {
      const slug = slugOf(str(input.product, 300));
      if (!slug) return fail("Give the product's slug or link.");
      const [{ getProductBySlug, getVariantCombos }, { liveBadges }, { plainText, clip }] = await Promise.all([
        import("@/lib/services/products"),
        import("@/lib/storefront/reads"),
        import("@/lib/seo/product-seo"),
      ]);
      const p = await getProductBySlug(slug);
      if (!p) return fail(`No product "${slug}". Use search_products to find the right one.`);
      const [combos, promos] = await Promise.all([getVariantCombos(p.id), liveBadges([p.id]).catch(() => ({}) as Awaited<ReturnType<typeof liveBadges>>)]);
      const promo = promos[p.id];
      const price = promo ? promo.final_price : Number(p.price);
      const was = promo ? promo.base_price : Number(p.original_price) || null;

      // Colour × size pairs that are on; a product without variations lists its sizes.
      const variants =
        combos.length > 0
          ? combos.map((c) => ({
              colour: c.color,
              size: c.sizes[0] ?? null,
              in_stock: c.stock > 0,
              stock: c.stock,
              ...(c.price ? { price_bdt: c.price.final } : {}),
            }))
          : (p.sizes ?? []).map((s) => ({ colour: null, size: s.size, in_stock: Number(s.stock) > 0, stock: Number(s.stock) || 0 }));

      return ok({
        name: p.title,
        name_bn: p.title_bn ?? null,
        category: [p.category, p.sub_category].filter(Boolean).join(" / "),
        price_bdt: price,
        ...(was && was > price ? { regular_price_bdt: was } : {}),
        ...(promo?.badge_label ? { offer: promo.badge_label } : {}),
        in_stock: Number(p.stock) > 0 || variants.some((v) => v.in_stock),
        colours: (p.colors ?? []).map((c) => c.name),
        variants,
        summary: clip(plainText(p.short_description || p.description), 300) || null,
        description: clip(plainText(p.description), 1200) || null,
        specs: p.specs && Object.keys(p.specs).length > 0 ? p.specs : null,
        rating: p.reviews_count > 0 ? { stars: p.rating, reviews: p.reviews_count } : null,
        url: url(`/products/${p.slug}`),
        how_to_buy: "Open the link, pick colour and size, add to cart and check out. Cash on delivery is available.",
      });
    }),
};

const deliveryFee: WebMcpTool = {
  name: "get_delivery_fee",
  description: `Delivery charge and expected delivery dates for an order from ${SITE_NOTE} Inside Dhaka city costs less than the rest of Bangladesh, and orders over a set amount are delivered free.`,
  inputSchema: {
    type: "object",
    properties: {
      district: { type: "string", description: "Delivery district in English, e.g. 'Dhaka', 'Chattogram', 'Gazipur'." },
      thana: { type: "string", description: "Thana / upazila in English, e.g. 'Mirpur', 'Uttara'. Decides inside/outside Dhaka city when the district is Dhaka." },
      order_subtotal: { type: "number", description: "Optional: the cart total in BDT, to check free delivery." },
    },
  },
  annotations: { readOnlyHint: true },
  execute: (input) =>
    guarded(async () => {
      const [{ loadCheckoutSettings }, geo] = await Promise.all([import("@/lib/checkout-settings"), import("@/lib/bd-geo")]);
      const s = await loadCheckoutSettings();
      const districtRaw = str(input.district, 60);
      const district = districtRaw.toLowerCase() === "dhaka" ? "Dhaka" : districtRaw;
      const thana = str(input.thana, 60);
      const subtotal = num(input.order_subtotal);
      const free = subtotal !== null && s.free_delivery_over > 0 && subtotal >= s.free_delivery_over;
      const override = geo.parseDhakaOverride(s.dhaka_inside_thanas);
      const insideList = override ?? geo.DHAKA_CITY_THANAS;
      const base = {
        fee_inside_dhaka_bdt: s.delivery_fee_dhaka,
        fee_outside_dhaka_bdt: s.delivery_fee_outside,
        free_delivery_over_bdt: s.free_delivery_over || null,
        friday_note: "Most couriers do not deliver on Friday.",
      };
      const eta = (inside: boolean) => {
        const w = geo.deliveryWindow(inside);
        return { from: day(w.start), to: day(w.end) };
      };

      // Outside Dhaka district the district is enough; inside it the thana decides.
      if (!district || (district === "Dhaka" && !thana)) {
        return ok({
          ...base,
          zone: "unknown",
          note: district === "Dhaka"
            ? "In Dhaka district the thana decides: these thanas pay the inside-Dhaka fee, the rest pay the outside fee."
            : "Give the district (and the thana inside Dhaka) for the exact fee.",
          ...(district === "Dhaka" ? { inside_dhaka_thanas: insideList } : {}),
        });
      }
      const inside = geo.isInsideDhaka(district, thana, override);
      return ok({
        ...base,
        zone: inside ? "inside_dhaka" : "outside_dhaka",
        fee_bdt: free ? 0 : inside ? s.delivery_fee_dhaka : s.delivery_fee_outside,
        ...(free ? { free_delivery: true } : {}),
        expected_delivery: eta(inside),
      });
    }),
};

const LOGO_CHOICES = ["none", "print", "dtf", "silicon", "embroidery"] as const;
const LINE_NAMES: Record<string, string> = {
  fabric: "jersey (fabric and making)",
  name: "printed names",
  number: "printed numbers",
  logo_print: "printed logo",
  logo_dtf: "DTF logo",
  logo_silicon: "silicon logo",
  logo_embroidery: "embroidered logo",
  full_sleeve: "full sleeve",
  shorts: "shorts",
  polo_collar: "polo collar",
  rush: "rush charge",
};

const customJersey: WebMcpTool = {
  name: "estimate_custom_jersey",
  description: `Price estimate for custom-made team jerseys from ${SITE_NOTE} (any design, the team's names and numbers). Call with no fabric first to see the fabrics and prices. The result is an estimate; staff confirm the final price after seeing the design. Ordering is done by the shopper on the custom jersey page.`,
  inputSchema: {
    type: "object",
    properties: {
      quantity: { type: "integer", minimum: 1, maximum: 1000, description: "How many jerseys." },
      fabric: { type: "string", description: "Fabric name or slug from the list this tool returns. Optional: without it the first fabric is priced." },
      sleeve: { type: "string", enum: ["short", "full"], description: "Default short." },
      jersey_type: { type: "string", enum: ["round", "polo"], description: "round = T-shirt neck, polo = with a collar. Default round." },
      shorts: { type: "boolean", description: "Matching shorts too." },
      names: { type: "boolean", description: "Player names printed." },
      numbers: { type: "boolean", description: "Player numbers printed." },
      logo: { type: "string", enum: [...LOGO_CHOICES], description: "How the team logo is made. Default none." },
      needed_by: { type: "string", description: "Date needed, YYYY-MM-DD. Sooner than the normal making time adds a rush charge." },
      delivery: { type: "string", enum: ["dhaka", "outside", "pickup"], description: "Where it goes: inside Dhaka, elsewhere, or picked up from the shop." },
    },
    required: ["quantity"],
  },
  annotations: { readOnlyHint: true },
  execute: (input) =>
    guarded(async () => {
      const res = await fetch("/api/custom-jersey/config");
      if (!res.ok) return fail("Custom jersey prices could not be loaded. Please try again later.");
      const config = (await res.json()) as import("@/lib/custom-jersey/types").CustomJerseyConfig;
      const { estimate, advanceFor, lowestPrice, parseLogoType } = await import("@/lib/custom-jersey/pricing");
      const fabrics = config.fabrics ?? [];
      if (fabrics.length === 0) return fail("No fabrics are open for custom orders right now. Please contact the shop.");

      const want = str(input.fabric, 80).toLowerCase();
      const fabric = want
        ? fabrics.find((f) => f.slug.toLowerCase() === want || f.name_en.toLowerCase() === want || (f.name_bn ?? "") === want) ??
          fabrics.find((f) => f.name_en.toLowerCase().includes(want) || f.slug.toLowerCase().includes(want))
        : fabrics[0];
      const fabricList = fabrics.map((f) => ({ slug: f.slug, name: f.name_en, name_bn: f.name_bn, one_piece_bdt: f.price_per_piece, lowest_price_bdt: lowestPrice(f).price, lowest_price_from_pieces: lowestPrice(f).from, about: f.description_en }));
      if (!fabric) return fail(`No fabric "${want}". Fabrics: ${fabrics.map((f) => f.name_en).join(", ")}.`);

      const neededRaw = str(input.needed_by, 10);
      const neededBy = /^\d{4}-\d{2}-\d{2}$/.test(neededRaw) ? neededRaw : null;
      const e = estimate(
        {
          fabricPrice: fabric.price_per_piece,
          fabricTiers: fabric.price_tiers,
          quantity: Math.min(1000, Math.max(1, Math.floor(num(input.quantity) ?? 1))),
          sleeve: input.sleeve === "full" ? "full" : "short",
          collar: input.jersey_type === "polo" ? "polo" : "round",
          withShorts: bool(input.shorts),
          withNames: bool(input.names),
          withNumbers: bool(input.numbers),
          logoType: parseLogoType(input.logo),
          neededBy,
        },
        config.pricing
      );
      const where = input.delivery === "pickup" ? "pickup" : input.delivery === "outside" ? "outside" : input.delivery === "dhaka" ? "dhaka" : null;
      const deliveryFee = where === "pickup" ? 0 : where === "outside" ? config.delivery.outside : where === "dhaka" ? config.delivery.dhaka : null;

      return ok({
        fabric: fabric.name_en,
        quantity: e.quantity,
        lines: e.lines.map((l) => ({ item: l.name ?? LINE_NAMES[l.key] ?? l.key.replace(/_/g, " "), quantity: l.quantity, unit_bdt: l.unit, amount_bdt: l.amount })),
        jerseys_total_bdt: e.total,
        per_piece_bdt: e.perPiece,
        ...(e.isRush ? { rush_charge_bdt: e.rushAmount } : {}),
        ...(e.tooSoon ? { warning: `That date is too soon: we need at least ${config.pricing.rush.min_days} days.` } : {}),
        delivery_fee_bdt: deliveryFee,
        ...(deliveryFee !== null ? { grand_total_bdt: e.total + deliveryFee } : { delivery_fees_bdt: config.delivery }),
        advance_to_start_bdt: advanceFor(e.total, config.pricing),
        normal_making_days: config.pricing.rush.normal_days,
        fabrics: fabricList,
        note: "Estimate only: staff confirm the final price after seeing the design. The rest is paid on delivery.",
        order_here: url("/custom-jersey"),
      });
    }),
};

const trackOrder: WebMcpTool = {
  name: "track_order",
  description: `Status of a website order from ${SITE_NOTE} Needs the order number and the phone number used for the order (both must match). Custom jersey orders are followed on the link sent to the customer, not here.`,
  inputSchema: {
    type: "object",
    properties: {
      order_id: { type: "string", description: "The order number, e.g. 'ORD-XXXXXXXXXX' (with or without #)." },
      phone: { type: "string", description: "The phone used for the order, Bangladesh format 01XXXXXXXXX." },
    },
    required: ["order_id", "phone"],
  },
  annotations: { readOnlyHint: true },
  execute: (input) =>
    guarded(async () => {
      const order_id = str(input.order_id, 40);
      const phone = str(input.phone, 20);
      if (!order_id || !phone) return fail("Give the order number and the phone number used for the order.");
      const res = await fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id, phone }),
      });
      const data = (await res.json().catch(() => ({}))) as { order?: unknown; error?: string };
      if (!res.ok || !data.order) return fail(data.error ?? "No order found with that number and phone.");
      return ok({ order: data.order, page: url("/track") });
    }),
};

function storeInfo(contact: StoreContact): WebMcpTool {
  return {
    name: "get_store_info",
    description: `Contact details and policies of ${SITE_NOTE} Phone, WhatsApp, email, shop address, payment methods, delivery fees and times, and returns.`,
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    execute: () =>
      guarded(async () => {
        const [{ loadCheckoutSettings }, { RETURN_DAYS }] = await Promise.all([import("@/lib/checkout-settings"), import("@/lib/nav")]);
        const s = await loadCheckoutSettings();
        return ok({
          name: "Arts Sports",
          phone: contact.phoneShown,
          whatsapp: `+${contact.whatsapp}`,
          email: contact.email,
          bulk_orders_email: contact.corporateEmail,
          shop_address: contact.address,
          shop_address_bn: contact.addressBn || null,
          map: contact.mapUrl || null,
          payment: ONLINE_PAYMENT ? ["cash on delivery", "online payment"] : ["cash on delivery"],
          delivery: {
            inside_dhaka_bdt: s.delivery_fee_dhaka,
            outside_dhaka_bdt: s.delivery_fee_outside,
            free_over_bdt: s.free_delivery_over || null,
            time: "Inside Dhaka 1-2 days, elsewhere 3-5 days after the order is handed to the courier.",
          },
          returns: `Returns within ${RETURN_DAYS} days. Details: ${url("/refund-policy")}`,
          pages: { shop: url("/shop"), custom_jersey: url("/custom-jersey"), track_order: url("/track"), shipping_policy: url("/shipping-policy") },
        });
      }),
  };
}

export function storefrontTools(opts: { contact: StoreContact; navigate: (path: string) => void }): WebMcpTool[] {
  return [searchProducts, productDetails, deliveryFee, customJersey, trackOrder, storeInfo(opts.contact), ...cartTools(opts.navigate)];
}
