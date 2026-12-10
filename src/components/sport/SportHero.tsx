"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { ArrowDown, Home } from "lucide-react";
import { HoverLink as Link } from "@/components/ui/HoverLink";
import { ChipIcon } from "@/components/ui/ChipIcon";
import { Ball } from "@/components/football/Ball";
import { Stadium } from "@/components/football/FootballScene";
import type { GearItem } from "@/components/product/GearCard";
import { useT } from "@/i18n/client";
import { formatMoney } from "@/i18n";
import { thumbUrl } from "@/lib/media/thumb";
import { sportJerseyHref, type StoreSport } from "@/lib/sports";
import { BatAndBall, RacketAndShuttle } from "./SportArt";
import "./sport-hero.css";

/**
 * Top of a sport page: the sport's own ground (pitch, 22 yards or court) with
 * the shop's real photos of what it sells standing on it, and the thing the
 * sport is played with in front of them.
 */

const BUTTON: Record<StoreSport, string> = { football: "sp-ticket", cricket: "sp-bat", badminton: "sp-racket" };

function PhotoCard({ item, price, first }: { item: GearItem; price: number; first: boolean }) {
  const { t, locale } = useT();
  const [failed, setFailed] = useState(false);
  const title = (locale === "bn" && item.title_bn) || item.title;
  const image = item.images[0];
  return (
    <Link href={`/products/${item.slug}`} className="sl-card">
      <span className="sl-photo">
        <Image
          src={failed ? image : thumbUrl(image)}
          onError={() => setFailed(true)}
          alt={title}
          fill
          loading="eager"
          fetchPriority={first ? "high" : undefined}
          sizes="(max-width: 1023px) 38vw, 220px"
          className="object-cover"
        />
        {item.stock <= 0 && <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-badge-discount text-white text-xs font-semibold">{t("home.bySport.soldOut")}</span>}
      </span>
      <span className="block truncate text-xs sm:text-sm font-semibold leading-snug">{title}</span>
      <span className="block font-display font-bold text-base sm:text-lg leading-tight tabular-nums">{formatMoney(price, locale)}</span>
    </Link>
  );
}

export function SportHero({ sport, featured, priceOf }: { sport: StoreSport; featured: GearItem[]; priceOf: (item: GearItem) => number }) {
  const { t } = useT();
  return (
    <section className="relative overflow-hidden bg-primary-container text-white">
      <Stadium className={`sl-ground sl-ground-${sport}`} />
      <div className="relative max-w-container-max mx-auto px-4 sm:px-6 pt-6 pb-20 sm:pt-10 sm:pb-24 grid lg:grid-cols-[1fr_1.1fr] gap-4 lg:gap-10 items-center">
        <div className="flex flex-col gap-4 sm:gap-5 as-rise">
          <nav aria-label="Breadcrumb" className="text-sm text-white/75 flex items-center gap-2">
            <Link href="/" aria-label="Arts Sports" className="inline-flex min-h-11 items-center hover:text-white">
              <Home className="w-4 h-4" />
            </Link>
            <span aria-hidden>/</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <ChipIcon of={[sport]} className="w-4 h-4" />
              {t(`site.nav.${sport}`)}
            </span>
          </nav>
          <h1 className="font-display uppercase font-bold leading-[1] tracking-tight text-[2.6rem] sm:text-6xl xl:text-7xl">
            <span className="block">{t(`sport.${sport}.title1`)}</span>
            <span className="block text-gold-ink">{t(`sport.${sport}.title2`)}</span>
          </h1>
          <p className="text-base sm:text-lg text-white/85 max-w-xl">{t(`sport.${sport}.text`)}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            <a href="#products" className={`sp-btn ${BUTTON[sport]} h-12 font-display uppercase tracking-wider text-sm font-bold inline-flex items-center gap-2`}>
              {t(`sport.${sport}.cta`)}
              <ArrowDown className="w-4 h-4" />
            </a>
            <Link href={sportJerseyHref(sport)} className="sp-btn sp-jersey h-12 font-display uppercase tracking-wider text-sm font-bold inline-flex items-center gap-2">
              {t("sport.ctaCustom")}
            </Link>
          </div>
        </div>

        <div className="sl-stage mx-auto" data-count={featured.length}>
          {featured.map((item, i) => (
            <div key={item.id} className="sl-slot" style={{ "--i": i } as CSSProperties}>
              <PhotoCard item={item} price={priceOf(item)} first={i === 0} />
            </div>
          ))}
          <div className={`sl-art sl-art-${sport}`} aria-hidden>
            {sport === "badminton" && <RacketAndShuttle />}
            {sport === "cricket" && <BatAndBall />}
            {sport === "football" && <Ball className="sl-move sl-ball" />}
          </div>
        </div>
      </div>
    </section>
  );
}
