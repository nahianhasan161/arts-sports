import { feedSite, loadFeedItems } from "@/lib/feeds/items";
import { getStoreFacts } from "@/lib/seo/store-facts";

/**
 * GET /feeds/meta.xml  (RSS 2.0 with the g: namespace)
 *
 * The XML twin of /api/feeds/meta (CSV): same items and fields, for Meta
 * Commerce Manager (Facebook / Instagram shop, catalogue ads). Add it in
 * Commerce Manager -> Catalogue -> Data sources -> Data feed -> Use a URL,
 * scheduled daily or hourly. Rows come from lib/feeds/items.ts.
 */
export const dynamic = "force-dynamic";

const esc = (v: string | number) =>
  String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Characters XML does not allow at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

const money = (n: number) => `${n.toFixed(2)} BDT`;
const GENDER: Record<string, string> = { men: "male", women: "female", kids: "unisex", unisex: "unisex" };

export async function GET(request: Request) {
  const site = feedSite(request);
  const [items, facts] = await Promise.all([loadFeedItems(site), getStoreFacts()]);
  if (!items) return new Response("Feed not configured", { status: 503 });

  const tag = (name: string, value: string | number | null | undefined) =>
    value === null || value === undefined || value === "" ? "" : `<g:${name}>${esc(value)}</g:${name}>`;

  const body = items
    .map((i) =>
      [
        "<item>",
        tag("id", i.id),
        tag("item_group_id", i.groupId),
        tag("title", i.title),
        tag("description", i.description),
        tag("link", i.link),
        tag("image_link", i.image),
        ...i.additionalImages.map((u) => tag("additional_image_link", u)),
        tag("availability", i.availability),
        tag("condition", "new"),
        tag("price", money(i.price)),
        i.salePrice != null ? tag("sale_price", money(i.salePrice)) : "",
        tag("brand", i.brand),
        tag("product_type", i.productType),
        tag("color", i.color),
        tag("size", i.size),
        tag("gender", GENDER[i.gender] ?? ""),
        i.gender === "kids" ? tag("age_group", "kids") : i.gender ? tag("age_group", "adult") : "",
        tag("quantity_to_sell_on_facebook", i.quantity),
        "</item>",
      ].join("")
    )
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${esc(facts.name)}</title>
<link>${esc(site)}</link>
<description>${esc("Custom jerseys, sportswear and sports accessories. Delivery all over Bangladesh.")}</description>
${body}
</channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
