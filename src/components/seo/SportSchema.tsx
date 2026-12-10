import { getServerUrl } from "@/lib/config";
import { sportPageHref, type StoreSport } from "@/lib/sports";

/** Structured data of a sport page: where it is on the site and the products it lists. */
export function SportSchema({ sport, name, items }: { sport: StoreSport; name: string; items: { slug: string; title: string }[] }) {
  const site = getServerUrl().replace(/\/+$/, "");
  const graph = [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Arts Sports", item: site },
        { "@type": "ListItem", position: 2, name, item: `${site}${sportPageHref(sport)}` },
      ],
    },
    ...(items.length > 0
      ? [
          {
            "@type": "ItemList",
            name,
            itemListElement: items.map((p, i) => ({
              "@type": "ListItem",
              position: i + 1,
              url: `${site}/products/${encodeURIComponent(p.slug)}`,
              name: p.title,
            })),
          },
        ]
      : []),
  ];
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c") }}
    />
  );
}
