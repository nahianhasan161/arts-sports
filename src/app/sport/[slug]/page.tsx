import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SportLanding } from "@/components/sport/SportLanding";
import { SportSchema } from "@/components/seo/SportSchema";
import { getSportLanding } from "@/lib/services/sport-landing";
import { getPublicFabrics, startPrice } from "@/lib/custom-jersey/designs-public";
import { loadPublicPricing } from "@/lib/custom-jersey/server";
import { getStoreFacts } from "@/lib/seo/store-facts";
import { parseSport, sportPageHref, STORE_SPORTS, type StoreSport } from "@/lib/sports";
import { getServerUrl, SHARE_IMAGE } from "@/lib/config";

/** /sport/badminton: one page per sport, made to send ads to. */
interface Props {
  params: Promise<{ slug: string }>;
}

const SEO: Record<StoreSport, { title: string; description: string }> = {
  football: {
    title: "Football: club jerseys, footballs and gloves in Bangladesh",
    description: "Club jerseys, footballs, goalkeeper gloves and shin guards, plus custom jerseys for your team from 1 piece. Cash on delivery all over Bangladesh.",
  },
  cricket: {
    title: "Cricket bats, gloves and team jerseys in Bangladesh",
    description: "Cricket bats, keeping gloves and trousers, plus custom cricket jerseys for your team from 1 piece. Cash on delivery all over Bangladesh.",
  },
  badminton: {
    title: "Badminton rackets, shuttles and strings in Bangladesh",
    description: "Badminton rackets, shuttlecocks, strings, grips and nets, plus custom jerseys for your team from 1 piece. Cash on delivery all over Bangladesh.",
  },
};

/** Cached like the home page: text is translated in the client sections, so nothing here reads cookies. */
export const revalidate = 60;
export const dynamicParams = false;
export function generateStaticParams() {
  return STORE_SPORTS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const sport = parseSport((await params).slug);
  if (!sport) return { robots: { index: false } };
  const { title, description } = SEO[sport];
  return {
    title,
    description,
    alternates: { canonical: sportPageHref(sport) },
    openGraph: {
      title: `${title} | Arts Sports`,
      description,
      url: `${getServerUrl().replace(/\/+$/, "")}${sportPageHref(sport)}`,
      type: "website",
      images: [{ url: SHARE_IMAGE, width: 1200, height: 630, alt: "Arts Sports" }],
    },
  };
}

export default async function SportPage({ params }: Props) {
  const sport = parseSport((await params).slug);
  if (!sport) notFound();
  const [data, fabrics, pricing, facts] = await Promise.all([getSportLanding(sport), getPublicFabrics(), loadPublicPricing(), getStoreFacts()]);
  return (
    <>
      <SportSchema sport={sport} name={SEO[sport].title} items={[...data.jerseys, ...data.main, ...data.more]} />
      <SportLanding
        data={data}
        startPrice={startPrice(fabrics, pricing)}
        delivery={{ dhaka: facts.deliveryDhaka, outside: facts.deliveryOutside, dhakaDays: facts.transitDays.dhaka, outsideDays: facts.transitDays.outside }}
        returnDays={facts.returnDays}
      />
    </>
  );
}
