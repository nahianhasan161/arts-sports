"use client";

import { useMemo, type ReactNode } from "react";
import { ArrowRight, Banknote, BadgeCheck, MessageCircle, Phone, RotateCcw, Truck } from "lucide-react";
import { HoverLink as Link } from "@/components/ui/HoverLink";
import { ChipIcon } from "@/components/ui/ChipIcon";
import { SectionHeading } from "@/components/home/HomeSections";
import { GearCard, type GearItem } from "@/components/product/GearCard";
import { ProductCard } from "@/components/product/ProductCard";
import { JerseyPreview } from "@/components/custom-jersey/JerseyPreview";
import { useStoreContact } from "@/components/contact/StoreContact";
import { useLiveBadges } from "@/lib/promotions/useLiveBadges";
import { useT } from "@/i18n/client";
import { formatMoney } from "@/i18n";
import { sportHref, sportJerseyHref, sportPageHref, STORE_SPORTS, type StoreSport } from "@/lib/sports";
import type { Pattern, StartPrice } from "@/lib/custom-jersey/types";
import type { SportLandingData } from "@/lib/services/sport-landing";
import { SportHero } from "./SportHero";

/**
 * A sport's own page (/sport/football, /cricket, /badminton): hero, what the
 * shop promises, jerseys where the sport has them, its gear, a jersey for the
 * shopper's team, and a way to ask. Made to be opened from an ad.
 */

const SECTION = "max-w-container-max mx-auto px-4 sm:px-6 pt-14 sm:pt-20 w-full";
const BIG = "sp-btn h-12 font-display uppercase tracking-wider text-sm font-bold inline-flex items-center gap-2";

/** The drawn team jersey of each sport. */
const KIT: Record<StoreSport, { pattern: Pattern; colors: string[]; name: string; number: string }> = {
  football: { pattern: "stripes", colors: ["#0b5332", "#0f6b41", "#f2c14e"], name: "YOUR NAME", number: "10" },
  cricket: { pattern: "side-panels", colors: ["#12336f", "#c92c3d", "#ffffff"], name: "YOUR NAME", number: "75" },
  badminton: { pattern: "chevron", colors: ["#f4f7f5", "#d92b2b", "#12202e"], name: "YOUR NAME", number: "1" },
};

interface Delivery {
  dhaka: number;
  outside: number;
  dhakaDays: [number, number];
  outsideDays: [number, number];
}

function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <div className="flex justify-center pt-8">
      <Link href={href} className="sp-btn sp-whistle h-11 inline-flex items-center gap-1.5 font-display uppercase tracking-wider text-xs font-bold">
        {children}
        <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
}

export function SportLanding({ data, startPrice, delivery, returnDays }: { data: SportLandingData; startPrice: StartPrice | null; delivery: Delivery; returnDays: number }) {
  const { t, locale } = useT();
  const { sport, featured, jerseys, main, more } = data;
  const ids = useMemo(() => [...new Set([...featured, ...main, ...more].map((i) => i.id))], [featured, main, more]);
  const live = useLiveBadges(ids);
  const priceOf = (item: GearItem) => live[item.id]?.final_price ?? item.price;

  const sportName = t(`site.nav.${sport}`);
  const gear = (items: GearItem[]) => (
    <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-7 sm:gap-x-5 sm:gap-y-9 pt-2">
      {items.map((item) => (
        <li key={item.id}>
          <GearCard item={item} price={priceOf(item)} was={Math.max(live[item.id]?.base_price ?? 0, item.original_price ?? 0)} />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col w-full pb-24">
      <SportHero sport={sport} featured={featured} priceOf={priceOf} />
      <Promises delivery={delivery} returnDays={returnDays} />

      <div id="products" className="scroll-mt-16">
        {jerseys.length > 0 && (
          <section className={SECTION}>
            <SectionHeading eyebrow={t("sport.jerseysEyebrow")} title={t("sport.jerseysTitle")} />
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-3 gap-y-7 sm:gap-x-5 sm:gap-y-9 pt-2">
              {jerseys.map((p) => (
                <ProductCard key={p.id} product={p} aspectRatio="square" />
              ))}
            </div>
            <More href={sport === "football" ? "/shop?category=jersey" : sportHref(sport)}>{t("sport.jerseysAll")}</More>
          </section>
        )}
        {main.length > 0 && (
          <section className={SECTION}>
            <SectionHeading eyebrow={t(`sport.${sport}.mainEyebrow`)} title={t(`sport.${sport}.mainTitle`)} />
            {gear(main)}
          </section>
        )}
        {more.length > 0 && (
          <section className={SECTION}>
            <SectionHeading eyebrow={t(`sport.${sport}.moreEyebrow`)} title={t(`sport.${sport}.moreTitle`)} />
            {gear(more)}
          </section>
        )}
        <More href={sportHref(sport)}>{t("sport.seeAll", { sport: sportName })}</More>
      </div>

      <TeamJersey sport={sport} price={startPrice === null ? null : t(startPrice.from > 1 ? "home.hero.fromQty" : "home.hero.from", { one: formatMoney(startPrice.one, locale), price: formatMoney(startPrice.price, locale), n: new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-IN").format(startPrice.from) })} />
      <Help sport={sport} />
    </div>
  );
}

/** Delivery, payment and returns, over the bottom edge of the hero. */
function Promises({ delivery, returnDays }: { delivery: Delivery; returnDays: number }) {
  const { t, locale } = useT();
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-IN").format(n);
  const days = ([from, to]: [number, number]) => t("sport.trust.days", { from: num(from), to: num(to) });
  const items = [
    { icon: Banknote, title: t("sport.trust.cod"), sub: t("sport.trust.codSub") },
    { icon: Truck, title: t("sport.trust.dhaka", { price: formatMoney(delivery.dhaka, locale) }), sub: days(delivery.dhakaDays) },
    { icon: Truck, title: t("sport.trust.outside", { price: formatMoney(delivery.outside, locale) }), sub: days(delivery.outsideDays) },
    { icon: RotateCcw, title: t("sport.trust.returns", { days: num(returnDays) }), sub: t("sport.trust.returnsSub") },
  ];
  return (
    <div className="relative z-10 max-w-container-max w-full mx-auto px-4 sm:px-6 -mt-12">
      <ul className="grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden rounded-2xl border border-border-light bg-border-light shadow-lg">
        {items.map(({ icon: Icon, title, sub }) => (
          <li key={title} className="flex items-center gap-2.5 sm:gap-3 bg-surface-card p-3 sm:p-4">
            <Icon className="w-6 h-6 shrink-0 text-gold-ink" />
            <span className="min-w-0">
              <span className="block font-bold text-on-surface text-[13px] sm:text-base leading-tight">{title}</span>
              <span className="block text-xs sm:text-sm text-text-muted mt-0.5">{sub}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TeamJersey({ sport, price }: { sport: StoreSport; price: string | null }) {
  const { t } = useT();
  const kit = KIT[sport];
  const points = [t("sport.team.point1"), t("sport.team.point2"), t("sport.team.point3")];
  return (
    <section className={SECTION}>
      <div className="relative overflow-hidden rounded-3xl bg-primary-container text-white p-6 sm:p-10 lg:p-14 grid lg:grid-cols-[1.2fr_1fr] gap-8 items-center">
        <div className="absolute inset-0 as-pitch-lines" aria-hidden />
        <div className="relative flex flex-col gap-4">
          <span className="text-sm font-bold text-gold-ink">{t("sport.team.eyebrow")}</span>
          <h2 className="font-display uppercase font-bold text-3xl sm:text-5xl leading-[1.05]">{t(`sport.${sport}.teamTitle`)}</h2>
          <p className="text-white/85 max-w-xl">{t(`sport.${sport}.teamText`)}</p>
          <ul className="flex flex-col gap-2">
            {[...(price ? [price] : []), ...points].map((text) => (
              <li key={text} className="flex items-center gap-2 text-sm sm:text-base font-semibold">
                <BadgeCheck className="w-5 h-5 shrink-0 text-gold-ink" />
                {text}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href={sportJerseyHref(sport)} className={`${BIG} sp-jersey`}>
              {t("sport.team.cta")}
            </Link>
            <Link href="/custom-jersey/gallery" className={`${BIG} sp-ticket`}>
              {t("sport.team.gallery")}
            </Link>
          </div>
        </div>
        <div className="relative flex justify-center max-w-md w-full mx-auto" aria-hidden>
          <JerseyPreview pattern={kit.pattern} colors={kit.colors} side="front" teamName="YOUR TEAM" number={kit.number} className="w-[54%] -rotate-6 drop-shadow-2xl" />
          <JerseyPreview pattern={kit.pattern} colors={kit.colors} side="back" name={kit.name} number={kit.number} className="w-[54%] -ml-[8%] mt-[8%] rotate-6 drop-shadow-2xl" />
        </div>
      </div>
    </section>
  );
}

/** Ask by phone or WhatsApp, and the way to the other sports' pages. */
function Help({ sport }: { sport: StoreSport }) {
  const { t } = useT();
  const contact = useStoreContact();
  return (
    <section className={`${SECTION} grid md:grid-cols-[1.6fr_1fr] gap-8 md:gap-12`}>
      <div className="flex flex-col gap-3 items-start">
        <h2 className="font-display uppercase font-bold text-on-surface text-2xl sm:text-3xl leading-tight">{t("sport.help.title")}</h2>
        <p className="text-on-surface-variant max-w-xl">{t("sport.help.text")}</p>
        <div className="flex flex-wrap gap-3 pt-1">
          <a href={`tel:${contact.phone}`} className={`${BIG} sp-goal`}>
            <Phone className="w-4 h-4" />
            {t("sport.help.call", { phone: contact.phoneShown })}
          </a>
          <a href={`https://wa.me/${contact.whatsapp}`} target="_blank" rel="noopener" className={`${BIG} sp-tennis sp-wa`}>
            <MessageCircle className="w-5 h-5" />
            {t("sport.help.whatsapp")}
          </a>
        </div>
      </div>
      <nav aria-label={t("sport.help.others")} className="flex flex-col gap-1">
        <p className="font-bold text-on-surface mb-1">{t("sport.help.others")}</p>
        {STORE_SPORTS.filter((s) => s !== sport).map((s) => (
          <Link key={s} href={sportPageHref(s)} className="group flex min-h-12 items-center gap-3 border-b border-border-light font-semibold text-on-surface hover:text-primary">
            <ChipIcon of={[s]} className="w-5 h-5 text-gold-ink" />
            <span className="flex-1">{t(`site.nav.${s}`)}</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        ))}
      </nav>
    </section>
  );
}
