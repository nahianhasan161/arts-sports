import { ok, fail, type WebMcpTool } from "./api";
import { SITE_NOTE, guarded, num, slugOf, str, url } from "./helpers";
import type { CheckoutPrefill } from "./checkout-prefill";

/**
 * WebMCP phase 2: the browser's AI assistant can fill the shopper's cart and
 * the checkout form. It can never place the order: `fill_checkout` opens
 * /checkout with the details in, and the shopper checks them and presses
 * "Place order" (the order API, risk score and Turnstile run as always).
 *
 * The cart is the same zustand store the pages use (localStorage), so what the
 * assistant adds shows in the cart drawer at once. Prices put in the cart are
 * the ones the product page would show (variation price, live promotion);
 * checkout prices every line again on the server.
 */

const lc = (x: string) => x.trim().toLowerCase();

async function cartStore() {
  return (await import("@/lib/store/cart-store")).useCartStore;
}

/** The cart as the agent sees it. */
async function cartView() {
  const [store, { loadCheckoutSettings }] = await Promise.all([cartStore(), import("@/lib/checkout-settings")]);
  const s = await loadCheckoutSettings();
  const items = store.getState().items;
  const subtotal = items.reduce((n, i) => n + i.price * i.quantity, 0);
  const free = s.free_delivery_over > 0 && subtotal >= s.free_delivery_over;
  return {
    items: items.map((i) => ({
      item_id: i.id,
      name: i.title,
      name_bn: i.title_bn ?? null,
      ...(i.color && i.color !== "Default" ? { colour: i.color } : {}),
      ...(i.size ? { size: i.size } : {}),
      quantity: i.quantity,
      unit_price_bdt: i.price,
      line_total_bdt: i.price * i.quantity,
      url: url(`/products/${i.slug}`),
    })),
    item_count: items.reduce((n, i) => n + i.quantity, 0),
    subtotal_bdt: subtotal,
    delivery_bdt: free ? { free: true } : { inside_dhaka: s.delivery_fee_dhaka, outside_dhaka: s.delivery_fee_outside },
    ...(!free && s.free_delivery_over > 0 && subtotal > 0 ? { free_delivery_after_bdt: s.free_delivery_over - subtotal } : {}),
    checkout: url("/checkout"),
  };
}

const addToCart: WebMcpTool = {
  name: "add_to_cart",
  description: `Put a product of ${SITE_NOTE} in the shopper's cart. Give the colour and size the shopper chose (get_product_details lists them). The cart opens on the page so the shopper sees it. Does not order anything.`,
  inputSchema: {
    type: "object",
    properties: {
      product: { type: "string", description: "The product's slug or page link." },
      colour: { type: "string", description: "Colour name. Needed when the product has more than one." },
      size: { type: "string", description: "Size (or option) name, e.g. 'M', 'XL', '42'. Needed when the product has more than one." },
      quantity: { type: "integer", minimum: 1, maximum: 20, description: "How many (default 1)." },
    },
    required: ["product"],
  },
  execute: (input) =>
    guarded(async () => {
      const slug = slugOf(str(input.product, 300));
      if (!slug) return fail("Give the product's slug or link.");
      const [{ getProductBySlug, getVariantCombos }, { liveBadges }, store, { trackEvent }] = await Promise.all([
        import("@/lib/services/products"),
        import("@/lib/storefront/reads"),
        cartStore(),
        import("@/lib/tracking/events"),
      ]);
      const p = await getProductBySlug(slug);
      if (!p) return fail(`No product "${slug}". Use search_products to find the right one.`);
      const [combos, promos] = await Promise.all([getVariantCombos(p.id), liveBadges([p.id]).catch(() => ({}) as Awaited<ReturnType<typeof liveBadges>>)]);
      const colours = p.colors ?? [];
      const sizes = p.sizes ?? [];

      // The same rules as the product page's pickers (ProductDetailClient).
      const pairAware = combos.length > 0 && colours.length > 0;
      const pairsFor = (color: string, size: string) =>
        combos.filter((c) => (c.color === null || c.color === lc(color)) && (c.sizes.length === 0 || !size || c.sizes.includes(lc(size))));
      const stockOf = (color: string, size: string) =>
        pairAware ? pairsFor(color, size).reduce((n, c) => n + c.stock, 0) : (sizes.find((s) => s.size === size)?.stock ?? p.stock);

      const wantColour = str(input.colour, 60);
      let color = "Default";
      if (colours.length > 0) {
        const hit = wantColour ? colours.find((c) => lc(c.name) === lc(wantColour)) : colours.length === 1 ? colours[0] : null;
        if (!hit) return fail(`${wantColour ? `No colour "${wantColour}". ` : "Choose a colour. "}Colours: ${colours.map((c) => c.name).join(", ")}.`);
        color = hit.name;
      }
      const wantSize = str(input.size, 40);
      let size = "";
      if (sizes.length > 0) {
        const hit = wantSize ? sizes.find((s) => lc(s.size) === lc(wantSize)) : sizes.length === 1 ? sizes[0] : null;
        if (!hit) {
          const open = sizes.filter((s) => stockOf(color, s.size) > 0).map((s) => s.size);
          return fail(`${wantSize ? `No size "${wantSize}". ` : "Choose a size. "}${open.length ? `In stock${colours.length ? ` in ${color}` : ""}: ${open.join(", ")}.` : "No size is in stock right now."}`);
        }
        size = hit.size;
      }
      if (pairAware && pairsFor(color, size).length === 0) return fail(`${color} is not sold in size ${size}. Pick another size or colour.`);
      const stock = stockOf(color, size);
      if (stock <= 0) return fail(`${[colours.length ? color : "", size].filter(Boolean).join(" / ") || "This product"} is out of stock.`);

      const quantity = Math.max(1, Math.min(20, Math.floor(num(input.quantity) ?? 1)));
      const promo = promos[p.id];
      const variantPrice = pairAware ? pairsFor(color, size).find((c) => c.price)?.price : undefined;
      const price = variantPrice?.final ?? promo?.final_price ?? p.price;
      const crossed = variantPrice ? variantPrice.regular : promo && promo.base_price > promo.final_price ? promo.base_price : (p.original_price ?? 0);

      const before = store.getState().items.find((i) => i.id === `${p.id}-${size}-${color}`)?.quantity ?? 0;
      store.getState().addItem(p, size, color, Math.min(quantity, stock), { price, original_price: Math.max(price, crossed) });
      const after = store.getState().items.find((i) => i.id === `${p.id}-${size}-${color}`)?.quantity ?? 0;
      trackEvent("AddToCart", {
        value: price * (after - before),
        items: [{ id: p.id, name: p.title, price, quantity: after - before, variant: `${size} / ${color}` }],
      });

      return ok({
        added: { name: p.title, ...(colours.length ? { colour: color } : {}), ...(size ? { size } : {}), quantity: after - before, unit_price_bdt: price },
        ...(after - before < quantity ? { note: `Only ${after - before} more could be added (stock limit).` } : {}),
        cart: await cartView(),
      });
    }),
};

const getCart: WebMcpTool = {
  name: "get_cart",
  description: `What is in the shopper's cart on ${SITE_NOTE} Items with item_id, quantities, prices, subtotal and delivery charge.`,
  inputSchema: { type: "object", properties: {} },
  annotations: { readOnlyHint: true },
  execute: () => guarded(async () => ok(await cartView())),
};

const updateCartItem: WebMcpTool = {
  name: "update_cart_item",
  description: "Change how many of a cart item the shopper wants; quantity 0 removes it. Use the item_id from get_cart or add_to_cart.",
  inputSchema: {
    type: "object",
    properties: {
      item_id: { type: "string", description: "The item_id from get_cart." },
      quantity: { type: "integer", minimum: 0, maximum: 20, description: "New quantity; 0 removes the item." },
    },
    required: ["item_id", "quantity"],
  },
  execute: (input) =>
    guarded(async () => {
      const store = await cartStore();
      const id = str(input.item_id, 200);
      const item = store.getState().items.find((i) => i.id === id);
      if (!item) return fail("That item is not in the cart. Call get_cart for the item_ids.");
      const q = num(input.quantity);
      if (q === null || q < 0) return fail("Give a quantity of 0 or more.");
      store.getState().updateQuantity(id, Math.min(20, Math.floor(q)));
      return ok({ cart: await cartView() });
    }),
};

/** District and thana (English or Bangla, any case) → the address picker's names. */
async function resolveAddress(districtRaw: string, thanaRaw: string) {
  const { DIVISIONS, districtsOf, thanasOf } = await import("@/lib/bd-geo");
  const same = (a: string, b: { name: string; bn: string }) => lc(a) === lc(b.name) || a.trim() === b.bn;
  for (const div of DIVISIONS) {
    const dist = districtsOf(div.name).find((d) => same(districtRaw, d));
    if (!dist) continue;
    const thanas = thanasOf(div.name, dist.name);
    const thana = thanas.find((t) => same(thanaRaw, t)) ?? thanas.find((t) => lc(t.name).startsWith(lc(thanaRaw)) && thanaRaw.trim().length >= 3);
    if (!thana) return { error: `No thana "${thanaRaw}" in ${dist.name}. Thanas: ${thanas.map((t) => t.name).join(", ")}.` };
    return { division: div.name, district: dist.name, thana: thana.name };
  }
  return { error: `No district "${districtRaw}". Use the English district name, e.g. Dhaka, Gazipur, Chattogram.` };
}

function fillCheckout(navigate: (path: string) => void): WebMcpTool {
  return {
    name: "fill_checkout",
    description: `Open the checkout of ${SITE_NOTE} with the shopper's delivery details filled in, for the items in the cart. It does NOT place the order: the shopper must check the form and press "Place order" themselves. Payment is chosen on the page (cash on delivery by default). Only use details the shopper gave you.`,
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "The shopper's full name." },
        phone: { type: "string", description: "Bangladesh mobile number, 01XXXXXXXXX." },
        email: { type: "string", description: "Optional email for the order updates." },
        district: { type: "string", description: "Delivery district (English or Bangla), e.g. 'Dhaka', 'Gazipur'." },
        thana: { type: "string", description: "Thana / upazila (English or Bangla), e.g. 'Mirpur', 'Tongi'." },
        address_line: { type: "string", description: "House, road, area: the rest of the address." },
        notes: { type: "string", description: "Optional note for the shop or courier." },
      },
      required: ["name", "phone", "district", "thana", "address_line"],
    },
    execute: (input) =>
      guarded(async () => {
        const [{ normalizeBdPhone }, { savePrefill }, { loadCheckoutSettings }, { isInsideDhaka, parseDhakaOverride }] = await Promise.all([
          import("@/lib/phone"),
          import("./checkout-prefill"),
          import("@/lib/checkout-settings"),
          import("@/lib/bd-geo"),
        ]);
        const cart = await cartView();
        if (cart.items.length === 0) return fail("The cart is empty. Add products with add_to_cart first.");

        const name = str(input.name, 80);
        if (name.length < 2) return fail("Give the shopper's name.");
        const phone = normalizeBdPhone(str(input.phone, 20));
        if (!phone) return fail("That phone number does not look right. It should be a Bangladesh mobile number like 01XXXXXXXXX.");
        const email = str(input.email, 120);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("That email does not look right.");
        const line = str(input.address_line, 200);
        if (line.length < 5) return fail("Give the house, road and area (at least a few words).");
        const where = await resolveAddress(str(input.district, 60), str(input.thana, 60));
        if ("error" in where) return fail(where.error!);

        const prefill: CheckoutPrefill = { name, phone, ...(email ? { email } : {}), ...where, line, ...(str(input.notes) ? { notes: str(input.notes, 500) } : {}) };
        savePrefill(prefill);
        // add_to_cart opened the cart drawer; it would cover the form the shopper has to check.
        (await cartStore()).getState().closeCart();
        const onCheckout = location.pathname === "/checkout" && !new URLSearchParams(location.search).has("mode");
        if (!onCheckout) navigate("/checkout");

        const s = await loadCheckoutSettings();
        const inside = isInsideDhaka(where.district, where.thana, parseDhakaOverride(s.dhaka_inside_thanas));
        const free = s.free_delivery_over > 0 && cart.subtotal_bdt >= s.free_delivery_over;
        const delivery = free ? 0 : inside ? s.delivery_fee_dhaka : s.delivery_fee_outside;
        return ok({
          status: "checkout_filled_waiting_for_shopper",
          order_placed: false,
          tell_the_shopper: "The checkout form is filled in. Please check your details, choose how to pay, and press Place order yourself.",
          deliver_to: `${line}, ${where.thana}, ${where.district}`,
          items: cart.items.map((i) => ({ name: i.name, quantity: i.quantity, line_total_bdt: i.line_total_bdt })),
          subtotal_bdt: cart.subtotal_bdt,
          delivery_bdt: delivery,
          estimated_total_bdt: cart.subtotal_bdt + delivery,
          note: "The final total is shown on the checkout page (coupons, points and any advance are applied there).",
        });
      }),
  };
}

export function cartTools(navigate: (path: string) => void): WebMcpTool[] {
  return [addToCart, getCart, updateCartItem, fillCheckout(navigate)];
}
