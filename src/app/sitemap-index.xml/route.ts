import { sitemapIndexResponse } from "@/lib/seo/sitemap-index";

export const revalidate = 3600;

export function GET() {
  return sitemapIndexResponse();
}
