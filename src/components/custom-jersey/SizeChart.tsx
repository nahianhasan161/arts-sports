"use client";

import { useId, useRef, useState } from "react";
import { Ruler, Scissors } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CopyPicture } from "@/components/shared/CopyPicture";
import { useT } from "@/i18n/client";
import { BOYS_CHART, MEN_CHART, type ChartSize } from "@/lib/custom-jersey/size-chart";

/** The shirt of the "how to measure" drawings, and the dashed line of each measurement. */
const SHIRT = "M22 8 L8 15 L2 30 L12 34 L16 27 L16 62 L48 62 L48 27 L52 34 L62 30 L56 15 L42 8 Q32 16 22 8 Z";
const MEASURES = [
  { key: "chest", line: "M18 30 H46" },
  { key: "length", line: "M25 11 V60" },
  { key: "sleeve", line: "M44 10 L57 31" },
] as const;

/** The size chart: boys, men, how to measure, and that any other size can be made. */
export function SizeChart({ id }: { id: string }) {
  const { t } = useT();
  return (
    <div id={id} className="flex flex-col gap-4">
      <div className="flex items-start gap-3 rounded-2xl border border-accent-gold bg-accent-gold-soft p-4">
        <Scissors className="w-5 h-5 shrink-0 mt-0.5 text-gold-ink" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm sm:text-base font-bold text-on-surface">{t("customJersey.sizeChart.customTitle")}</p>
          <p className="text-sm text-on-surface-variant mt-0.5">{t("customJersey.sizeChart.customText", { custom: t("customJersey.roster.custom") })}</p>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <ChartTable title={t("customJersey.sizeChart.boys")} sub={t("customJersey.sizeChart.boysSub")} sizes={BOYS_CHART} />
        <ChartTable title={t("customJersey.sizeChart.men")} sub={t("customJersey.sizeChart.menSub")} sizes={MEN_CHART} />
      </div>

      <div className="rounded-2xl border border-border-light bg-surface-card p-4">
        <p className="text-sm font-bold text-on-surface">{t("customJersey.sizeChart.howTitle")}</p>
        <ul className="grid sm:grid-cols-3 gap-3 mt-3">
          {MEASURES.map((m) => (
            <li key={m.key} className="flex items-center gap-3">
              <svg viewBox="0 0 64 68" className="w-14 h-14 shrink-0 text-on-surface-variant" fill="none" aria-hidden>
                <path d={SHIRT} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                <path d={m.line} className="stroke-accent-gold" strokeWidth="2.5" strokeDasharray="4 3" />
              </svg>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-on-surface">{t(`customJersey.sizeChart.how.${m.key}.title`)}</span>
                <span className="block text-xs text-text-muted">{t(`customJersey.sizeChart.how.${m.key}.text`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ChartTable({ title, sub, sizes }: { title: string; sub: string; sizes: readonly ChartSize[] }) {
  const { t } = useT();
  const unit = t("customJersey.sizeChart.inch");
  const heading = useId();
  return (
    <div className="rounded-2xl border border-border-light bg-surface-card overflow-hidden">
      {/* Not a <caption>: in the copied picture its height is added to the rows and the last one is cut off. */}
      <div id={heading} className="px-4 py-3">
        <span className="block text-base font-bold text-on-surface">{title}</span>
        <span className="block text-xs text-text-muted">{sub}</span>
      </div>
      <table aria-labelledby={heading} className="w-full text-center text-sm text-on-surface">
        <thead className="bg-primary-container text-white">
          <tr>
            <th scope="col" className="w-1/3 py-2.5 font-semibold">{t("customJersey.sizeChart.size")}</th>
            <th scope="col" className="w-1/3 py-2.5 font-semibold">{t("customJersey.sizeChart.chest")} <span className="text-xs font-normal">({unit})</span></th>
            <th scope="col" className="w-1/3 py-2.5 font-semibold">{t("customJersey.sizeChart.length")} <span className="text-xs font-normal">({unit})</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-light tabular-nums">
          {sizes.map((s) => (
            <tr key={s.label} className="even:bg-surface-subtle">
              <th scope="row" className="py-2.5 font-bold whitespace-nowrap">
                {s.label}
                {s.alias && <span className="ml-1 text-xs font-normal text-text-muted">({s.alias})</span>}
              </th>
              <td className="py-2.5">{s.chest}</td>
              <td className="py-2.5">{s.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Copies the chart as one picture, for pasting into a chat. */
function ChartCopy({ id }: { id: string }) {
  const { t } = useT();
  return <CopyPicture targetId={id} title={t("customJersey.sizeChart.title")} fileName="arts-sports-size-chart.png" />;
}

/** The chart as a section of /custom-jersey, at the end of the page. */
export function SizeChartSection() {
  const { t } = useT();
  const id = useId();
  return (
    <section id="size-chart" className="scroll-mt-20 max-w-container-max mx-auto px-4 sm:px-6 pt-14 sm:pt-20 w-full">
      <div className="flex flex-col gap-1.5 mb-5 max-w-2xl">
        <span className="inline-flex items-center gap-2 text-gold-ink font-display text-xs uppercase tracking-[0.2em] font-bold">
          <span className="w-6 h-0.5 bg-accent-gold" />
          {t("customJersey.sizeChart.eyebrow")}
          <ChartCopy id={id} />
        </span>
        <h2 className="font-display uppercase font-bold text-on-surface text-2xl sm:text-3xl leading-tight">{t("customJersey.sizeChart.title")}</h2>
      </div>
      <SizeChart id={id} />
    </section>
  );
}

/** Opens the chart over the order form, so a half-filled form keeps its place. */
export function SizeChartButton() {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  // Focus starts on the title: the first button is at the end, and focusing it would scroll past the chart.
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="sp-btn sp-ticket shrink-0 h-11 inline-flex items-center gap-2 text-sm font-bold">
        <Ruler className="w-4 h-4" /> {t("customJersey.sizeChart.open")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent initialFocus={title} className="sm:max-w-3xl max-h-[88dvh] overflow-y-auto">
          <DialogTitle ref={title} tabIndex={-1} className="outline-none font-display uppercase font-bold text-lg text-on-surface pr-8">{t("customJersey.sizeChart.title")}</DialogTitle>
          <div className="flex items-center text-xs font-bold text-gold-ink pl-2 -my-2"><ChartCopy id={id} /></div>
          <SizeChart id={id} />
          <button type="button" onClick={() => setOpen(false)} className="sp-btn sp-bat h-11 font-display uppercase tracking-wider text-sm font-bold">
            {t("customJersey.sizeChart.ok")}
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}
