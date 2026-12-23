import React from "react";
import type { Metadata } from "next";
import { getSportShowcase } from "@/lib/services/sport-showcase";
import { categoryHref, getClubJerseys, getHomeReviews } from "@/lib/services/home";
import { getPublicCatalogue, getPublicFabrics, startPrice } from "@/lib/custom-jersey/designs-public";
import { loadPublicPricing } from "@/lib/custom-jersey/server";
import { FABRIC_CATEGORIES } from "@/lib/custom-jersey/types";
import { ProductCard } from "@/components/product/ProductCard";
import { ErrorBoundary, ProductGridErrorFallback } from "@/components/ui/ErrorBoundary";
import { HomeSchema } from "@/components/seo/HomeSchema";
import {
  CatalogueShowcase,
  ClubJerseysHeading,
  ClubJerseysMore,
  CustomerReviews,
  EmptyProducts,
  FabricQuality,
  HomeHero,
  HowItWorks,
  Perks,
  ShopCategories,
  SportsMarquee,
  TeamBand,
  WhyUs,
} from "@/components/home/HomeSections";
import { SportShowcase } from "@/components/home/SportShowcase";
import { getServerUrl, SHARE_IMAGE } from "@/lib/config";

export const metadata: Metadata = {
  title: "Arts Sports | Custom Jerseys, Sportswear & Accessories in Bangladesh",
  description:
    "Design your own team jersey with names, numbers and logo from just 1 piece, or shop jerseys, sportswear and sports accessories. Delivery all over Bangladesh.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Arts Sports | Custom Jerseys & Sportswear",
    description: "Your team. Your jersey. Custom kits from 1 piece, with names, numbers and your logo.",
    url: getServerUrl(),
    type: "website",
    images: [{ url: SHARE_IMAGE, width: 1200, height: 630, alt: "Arts Sports" }],
  },
};

/**
 * Served from the ISR cache and rebuilt in the background at most once a
 * minute. Text is translated in the client sections (useT), so the page
 * reads no cookies and stays cacheable.
 */
export const revalidate = 60;

export default async function HomePage() {
  const [clubJerseys, catalogue, fabrics, pricing, bySport, reviews, jerseysHref, sportswearHref] = await Promise.all([
    getClubJerseys(10),
    getPublicCatalogue({ limit: 12 }),
    getPublicFabrics(),
    loadPublicPricing(),
    getSportShowcase().catch(() => null),
    getHomeReviews(),
    categoryHref("jersey"),
    categoryHref("t-shirt"),
  ]);
  // Every fabric of the order form, by price group (owner, 2026-12-24: with two per group shoppers thought the others were missing).
  const grouped = FABRIC_CATEGORIES.flatMap((c) => fabrics.filter((f) => f.category === c));
  const shown = [...grouped, ...fabrics.filter((f) => !grouped.includes(f))];

  return (
    <div className="flex flex-col w-full pb-24">
      <HomeSchema jerseys={clubJerseys} />

      <HomeHero startPrice={startPrice(fabrics)} />
      <Perks normalDays={pricing.rush.normal_days} />
      <ShopCategories jerseysHref={jerseysHref} sportswearHref={sportswearHref} accessoriesHref="/shop?category=accessories" />
      {/* Club jerseys only, then the gear with the big items first (owner, 2026-12-10) */}
      <section className="max-w-container-max mx-auto px-4 sm:px-6 pt-16 sm:pt-24 w-full">
        <ClubJerseysHeading />
        <ErrorBoundary fallback={<ProductGridErrorFallback />}>
          {clubJerseys.length === 0 ? (
            <EmptyProducts />
          ) : (
            <div className="max-sm:[&>*:nth-child(n+5)]:hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-3 gap-y-7 sm:gap-x-5 sm:gap-y-9 pt-4">
              {clubJerseys.map((product) => (
                <ProductCard key={product.id} product={product} aspectRatio="square" />
              ))}
            </div>
          )}
        </ErrorBoundary>
        {clubJerseys.length > 0 && <ClubJerseysMore />}
      </section>

      {bySport && <SportShowcase data={bySport} />}
      <CatalogueShowcase designs={catalogue.designs} categories={catalogue.categories} />
      <FabricQuality fabrics={shown} />
      <HowItWorks advancePercent={pricing.advance_percent} />

      <CustomerReviews reviews={reviews} />
      <TeamBand />
      <div className="pt-16 sm:pt-24">
        <SportsMarquee />
      </div>
      <WhyUs />
    </div>
  );
}

