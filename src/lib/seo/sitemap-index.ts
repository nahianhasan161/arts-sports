import { getServerUrl } from "@/lib/config";

/**
 * Sitemap index served at the addresses tools and people guess
 * (/sitemap_index.xml from Yoast/WordPress habits, /sitemap-index.xml).
 * It lists the one real sitemap, /sitemap.xml, so every guess ends there.
 */
export function sitemapIndexResponse(): Response {
  const site = getServerUrl().replace(/\/+$/, "");
  const body =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `  <sitemap><loc>${site}/sitemap.xml</loc><lastmod>${new Date().toISOString()}</lastmod></sitemap>\n` +
    `</sitemapindex>\n`;
  return new Response(body, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600, s-maxage=3600" },
  });
}
