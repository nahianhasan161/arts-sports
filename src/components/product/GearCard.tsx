"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowRight, Backpack, Images } from "lucide-react";
import { HoverLink as Link } from "@/components/ui/HoverLink";
import { useT } from "@/i18n/client";
import { formatMoney } from "@/i18n";
import { thumbUrl } from "@/lib/media/thumb";
import type { ShowcaseItem } from "@/lib/services/sport-showcase";
import { SportCard } from "./SportCard";

export type GearItem = Omit<ShowcaseItem, "sports">;

/** A piece of gear: photo, sport, title, price and "sold out" when it is. On the same plain card as the shop grid. */
export function GearCard({ item, sport, price, was }: { item: GearItem; sport?: string | null; price: number; was: number }) {
  const { t, locale } = useT();
  const [thumbFailed, setThumbFailed] = useState(false);
  const title = (locale === "bn" && item.title_bn) || item.title;
  const image = item.images?.[0];
  const soldOut = item.stock <= 0;
  return (
    <Link
      href={`/products/${item.slug}`}
      className="block h-full rounded-[14px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
    >
      <SportCard
        frame="plain"
        media={
          <div className="relative aspect-square sm:aspect-[4/5]">
            {image ? (
              <Image
                src={thumbFailed ? image : thumbUrl(image)}
                onError={() => setThumbFailed(true)}
                alt={title}
                fill
                sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
                className={`object-cover ${soldOut ? "grayscale" : ""}`}
              />
            ) : (
              <Backpack className="absolute inset-0 m-auto w-12 h-12 text-text-muted" />
            )}
            <div className="absolute top-1.5 inset-x-1.5 sm:top-2 sm:inset-x-2 flex items-start justify-between gap-1">
              {sport ? (
                <span className="min-w-0 truncate px-1.5 sm:px-2 py-0.5 rounded-full bg-black/55 backdrop-blur text-white text-xs font-semibold uppercase sm:tracking-wider">{sport}</span>
              ) : (
                <span />
              )}
              {soldOut ? (
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-badge-discount text-white text-xs font-semibold">{t("home.bySport.soldOut")}</span>
              ) : (
                item.images?.length > 1 && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-black/55 backdrop-blur text-white text-xs font-semibold">
                    <Images className="w-3 h-3" />
                    {item.images.length}
                  </span>
                )
              )}
            </div>
          </div>
        }
      >
        <p className="min-h-[2.5em] font-display uppercase text-sm sm:text-base font-bold leading-tight line-clamp-2">{title}</p>
        <div className="mt-auto pt-1.5 flex items-center justify-between gap-2">
          <span className="flex flex-wrap items-baseline gap-x-2 min-w-0">
            <span className="as-sc-price font-display font-bold text-lg sm:text-xl leading-tight tabular-nums">{formatMoney(price, locale)}</span>
            {was > price && <span className="text-xs line-through tabular-nums">{formatMoney(was, locale)}</span>}
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 group-hover:translate-x-0.5 transition-transform" />
        </div>
      </SportCard>
    </Link>
  );
}
