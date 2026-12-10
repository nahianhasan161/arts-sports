"use client";

import { useMemo, useState } from "react";
import { HoverLink as Link } from "@/components/ui/HoverLink";
import { ArrowRight, Medal } from "lucide-react";
import { useT } from "@/i18n/client";
import { useLiveBadges } from "@/lib/promotions/useLiveBadges";
import type { ShowcaseItem, SportShowcaseData, ShowcaseSport } from "@/lib/services/sport-showcase";
import { sortGear } from "@/lib/products/picks";
import { parseSport, sportPageHref } from "@/lib/sports";
import { GearCard } from "@/components/product/GearCard";
import { AllIcon, ChipIcon } from "@/components/ui/ChipIcon";
import { SectionHeading } from "./HomeSections";

/** Sports gear (bats, rackets, balls, gloves...) with a tab per sport, big items first. */

const LIMIT = 8;

/** One from each sport in turn, so the "all" tab shows a mix; still big items first and what can be bought before sold out. */
function mixSports(items: ShowcaseItem[]): ShowcaseItem[] {
  const groups = new Map<string, ShowcaseItem[]>();
  for (const item of items) {
    const key = item.sports[0] ?? "";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const lists = [...groups.values()];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  const mixed = Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
  return sortGear(mixed, true);
}

export function SportShowcase({ data }: { data: SportShowcaseData }) {
  const { t, locale } = useT();
  const [active, setActive] = useState<string | null>(null);
  const name = (s: ShowcaseSport) => (locale === "bn" && s.name_bn) || s.name;

  const { sports } = data;
  const shown = useMemo(
    () => (active ? data.items.filter((i) => i.sports.includes(active)) : mixSports(data.items)).slice(0, LIMIT),
    [data, active]
  );
  const ids = useMemo(() => data.items.map((i) => i.id), [data]);
  const live = useLiveBadges(ids);

  const chip = (on: boolean) =>
    `sp-chip ${on ? "sp-on" : ""} shrink-0 h-9 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider`;
  const activeSport = sports.find((s) => s.slug === active);
  const page = parseSport(active);
  const href = page ? sportPageHref(page) : active ? `/shop?sport=${active}` : "/shop";

  return (
    <section id="by-sport" className="max-w-container-max mx-auto px-4 sm:px-6 pt-16 sm:pt-24 w-full scroll-mt-20">
      <SectionHeading
        eyebrow={t("home.bySport.eyebrow")}
        title={t("home.bySport.title")}
        text={t("home.bySport.text")}
      />
      {sports.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 py-0.5 mb-4">
          <button type="button" aria-pressed={active === null} className={chip(active === null)} onClick={() => setActive(null)}>
            <AllIcon />
            {t("home.bySport.all")}
          </button>
          {sports.map((s) => (
            <button key={s.slug} type="button" aria-pressed={active === s.slug} className={chip(active === s.slug)} onClick={() => setActive(s.slug)}>
              <ChipIcon of={[s.slug, s.name, s.name_bn]} fallback={Medal} />
              {name(s)}
            </button>
          ))}
        </div>
      )}
      <ul className="max-sm:[&>*:nth-child(n+5)]:hidden grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-9 pt-4 pb-2">
        {shown.map((item) => {
          const sport = activeSport ?? sports.find((s) => s.slug === item.sports[0]);
          const price = live[item.id]?.final_price ?? item.price;
          return (
            <li key={item.id}>
              <GearCard
                item={item}
                sport={sport ? name(sport) : null}
                price={price}
                was={Math.max(live[item.id]?.base_price ?? 0, item.original_price ?? 0)}
              />
            </li>
          );
        })}
      </ul>
      <div className="flex justify-center pt-6">
        <Link href={href} className="sp-btn sp-bat h-11 font-display uppercase tracking-wider text-xs font-bold inline-flex items-center gap-2">
          {activeSport ? t("home.bySport.viewSport", { sport: name(activeSport) }) : t("home.bySport.viewAll")}
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </section>
  );
}
