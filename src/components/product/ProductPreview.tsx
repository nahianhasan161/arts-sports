"use client";

import Image from "next/image";
import { ChevronRight, Home } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/client";
import { formatMoney } from "@/i18n";
import type { ProductPreviewData } from "@/lib/store/nav-preview";

/**
 * The product page drawn from what the tapped card already knew (name, price,
 * grid photo), shown at once while the real page loads. Laid out like
 * app/products/[slug]/ProductDetailClient.tsx so the swap is calm: text and
 * the small photo first, the full photo and the rest when the page arrives.
 */
export function ProductPreview({ data }: { data: ProductPreviewData }) {
  const { t, locale } = useT();
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="w-full pb-32 lg:pb-space-3xl">
      <span className="sr-only">{t("store.pdp.opening")}</span>
      <div className="w-full bg-surface-subtle border-b border-border-light py-0 md:py-1">
        <div className="max-w-container-max mx-auto px-space-base flex items-center gap-1.5 text-xs text-text-muted min-h-11 md:min-h-8">
          <Home className="w-3.5 h-3.5" />
          <span>{t("store.shop.home")}</span>
          <ChevronRight className="w-3 h-3 opacity-40" />
          <span>{t("store.shop.shop")}</span>
          <ChevronRight className="w-3 h-3 opacity-40" />
          <span className="text-on-surface font-semibold truncate max-w-xs md:max-w-none">{data.title}</span>
        </div>
      </div>

      <section className="w-full py-space-xl">
        <div className="max-w-container-max mx-auto px-space-base">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl lg:gap-space-2xl items-start">
            <div className="lg:col-span-7">
              <div className="relative w-full aspect-[4/5] bg-surface-subtle rounded-xl overflow-hidden border border-border-light shadow-sm">
                {data.image && <Image src={data.image} alt="" fill sizes="(max-width: 1024px) 100vw, 55vw" className="object-cover" />}
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col gap-space-lg">
              <div>
                {data.section && (
                  <span className="text-gold-ink font-display text-xs tracking-widest uppercase font-bold block mb-1">{data.section}</span>
                )}
                <h1 className="font-display text-2xl sm:text-3xl text-primary uppercase tracking-tight font-bold leading-tight">{data.title}</h1>
                <Skeleton className="mt-3 h-5 w-28 rounded-full" />
              </div>

              <div className="bg-surface-subtle p-space-base rounded-xl border border-border-light flex items-baseline flex-wrap gap-x-3 gap-y-1.5">
                <span className="font-display text-2xl sm:text-3xl font-bold text-on-surface whitespace-nowrap tabular-nums">
                  {formatMoney(data.price, locale)}
                </span>
                {data.was && data.was > data.price && (
                  <span className="text-sm text-text-muted line-through whitespace-nowrap">{formatMoney(data.was, locale)}</span>
                )}
              </div>

              <div className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <div className="flex gap-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-11 w-12 rounded-lg" />
                  ))}
                </div>
              </div>
              <div className="flex gap-3">
                <Skeleton className="h-12 flex-1 rounded-xl" />
                <Skeleton className="h-12 flex-1 rounded-xl" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
