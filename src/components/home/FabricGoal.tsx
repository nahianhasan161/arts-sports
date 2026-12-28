"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Dialog } from "@base-ui/react/dialog";
import dynamic from "next/dynamic";
import { X, ZoomIn } from "lucide-react";
import { Ball } from "@/components/football/Ball";
import { formatMoney, localized } from "@/i18n";
import { useT } from "@/i18n/client";
import { fabricPicture } from "@/lib/custom-jersey/fabric-pictures";
import { lowestPrice } from "@/lib/custom-jersey/pricing";
import { FABRIC_CATEGORIES, type Fabric } from "@/lib/custom-jersey/types";
import "./fabric-goal.css";

const FabricViewer = dynamic(() => import("@/components/custom-jersey/FabricViewer").then((m) => m.FabricViewer), { ssr: false });

/**
 * The fabrics of the order form as three jerseys on the crossbar of a goal, one per price
 * group (every fabric as its own shirt confused people): the group's name and price where a
 * player's name and number go, and its fabrics as small jerseys on a rope that hangs in a half moon under it. Tapping a small jersey zooms into its weave; tapping the big one opens
 * the group: picture, description and prices of each fabric, and a button to order in it.
 * The close-up of the weave loads when the goal comes near the screen; until then a simple
 * drawn weave stands in. Looks and motion: fabric-goal.css.
 */

const SHIRT = "M70 8L40 18Q24 23 17 40L2 88Q1 92 5 94L33 104Q37 105 38 101L43 84V204Q43 210 49 210.500Q100 216 151 210.500Q157 210 157 204V84L162 101Q163 105 167 104L195 94Q199 92 198 88L183 40Q176 23 160 18L130 8Q100 22 70 8Z";
/* Dark enough for white letters. */
const COLOURS = ["#b5162b", "#1d4aa8", "#6a2490", "#0b6470", "#a3400a", "#26323f"];
/* The small jerseys: bright, so the weave shows; every fabric of a group gets its own. */
const MINI = ["#ffc928", "#4db8ff", "#ff8b3d", "#5bd67a", "#ff7bac", "#35d3c5", "#b9a0ff", "#ff6b5e"];

type Weave = "mesh" | "interlock" | "pique" | "jacquard" | "hex" | "twill";

/** The weave to draw, read from the fabric's name; the shop adds fabrics itself. */
function weaveOf(f: Fabric): Weave {
  const name = `${f.slug} ${f.name_en}`.toLowerCase();
  if (/honey|comb|hex/.test(name)) return "hex";
  if (/mesh|net/.test(name)) return "mesh";
  if (/jac|premium/.test(name)) return "jacquard";
  if (/pique|polo|lacoste/.test(name)) return "pique";
  if (/inter|pp|rib|knit/.test(name)) return "interlock";
  return "twill";
}

/** One repeat of the weave: size, then the drawing. */
function Cloth({ weave, id }: { weave: Weave; id: string }) {
  const dark = "rgb(0 0 0 / 0.3)";
  const light = "rgb(255 255 255 / 0.2)";
  switch (weave) {
    case "mesh":
      return (
        <pattern id={id} width="9" height="9" patternUnits="userSpaceOnUse">
          <path d="M2.300 2.300h.01M6.800 6.800h.01" stroke="rgb(0 0 0 / 0.42)" strokeWidth="3.400" strokeLinecap="round" />
        </pattern>
      );
    case "interlock":
      return (
        <pattern id={id} width="8" height="7" patternUnits="userSpaceOnUse">
          <path d="M0 0l4 4 4-4" fill="none" stroke={light} strokeWidth="1.600" />
          <path d="M0 0v7" stroke={dark} strokeWidth="1.200" />
        </pattern>
      );
    case "pique":
      return (
        <pattern id={id} width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M1 1h3v3H1zM5 5h3v3H5z" fill={dark} />
          <path d="M1 4.500h3M5 .5h3" stroke={light} />
        </pattern>
      );
    case "jacquard":
      return (
        <pattern id={id} width="26" height="36" patternUnits="userSpaceOnUse">
          <path d="M13 1l12 17-12 17L1 18z" fill="rgb(255 255 255 / 0.13)" />
          <path d="M13 9l6.500 9-6.500 9-6.500-9z" fill={dark} />
        </pattern>
      );
    case "hex":
      return (
        <pattern id={id} width="14" height="24.200" patternUnits="userSpaceOnUse">
          <path d="M7 0v4l7 4v8l-7 4-7-4V8l7-4M7 20v4.200" fill="none" stroke={light} strokeWidth="1.600" />
        </pattern>
      );
    default:
      return (
        <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <path d="M1 0v6" stroke={light} strokeWidth="1.500" />
        </pattern>
      );
  }
}

function Shirt({ fabric, id, colour, near }: { fabric: Fabric; id: string; colour: string; near: boolean }) {
  const picture = near ? fabricPicture(fabric) : null;
  return (
    <svg viewBox="0 0 200 216" className="as-fg-shirt" aria-hidden focusable="false">
      <defs>
        <Cloth weave={weaveOf(fabric)} id={`${id}-w`} />
        <clipPath id={`${id}-c`}>
          <path d={SHIRT} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}-c)`}>
        <path d={SHIRT} fill={colour} />
        {fabric.image_url ? (
          <>
            <image href={fabric.image_url} width="200" height="216" preserveAspectRatio="xMidYMid slice" />
            <path d="M43 34h114v166H43z" fill="rgb(8 14 20 / 0.82)" />
          </>
        ) : picture ? (
          // White cloth, multiplied onto the shirt's colour.
          <image href={picture.thumb} width="200" height="216" preserveAspectRatio="xMidYMid slice" className="as-fg-weave" />
        ) : (
          <path d={SHIRT} fill={`url(#${id}-w)`} />
        )}
        {/* Sleeve seams, folds, cuffs and hem */}
        <path d="M43 84Q42 48 58 13M157 84q1-36-15-71" fill="none" stroke="rgb(0 0 0 / 0.35)" strokeWidth="2" />
        <path d="M43 84Q58 150 52 212M157 84q-15 66-9 128" fill="none" stroke="rgb(0 0 0 / 0.16)" strokeWidth="9" />
        <path d="M0 87l39 13.500M200 87l-39 13.500M40 205q60 9 120 0" fill="none" stroke="#fff" strokeWidth="5" />
      </g>
      <path d="M70 8Q100 22 130 8Q100 33 70 8Z" fill="#0b1118" />
      <path d="M70 8Q100 36 130 8" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <path d={SHIRT} fill="none" stroke="rgb(0 0 0 / 0.45)" strokeWidth="1.500" />
    </svg>
  );
}

/** A small jersey in one fabric: the weave close up, multiplied onto its own colour. */
function MiniShirt({ id, cloth, colour }: { id: string; cloth?: string; colour: string }) {
  return (
    <svg viewBox="-6 0 212 220" aria-hidden focusable="false">
      <clipPath id={id}>
        <path d={SHIRT} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <path d={SHIRT} fill={colour} />
        {cloth && <image href={cloth} x="-90" y="-82" width="380" height="380" preserveAspectRatio="xMidYMid slice" className="as-fg-weave" />}
        <path d="M43 84Q42 48 58 13M157 84q1-36-15-71" fill="none" stroke="rgb(0 0 0 / 0.35)" strokeWidth="4" />
        <path d="M0 87l39 13.500M200 87l-39 13.500M40 205q60 9 120 0" fill="none" stroke="#fff" strokeWidth="14" />
      </g>
      <path d={SHIRT} fill="none" stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
      <path d="M70 8Q100 36 130 8" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" />
    </svg>
  );
}

/* One rope hangs from sleeve to sleeve under the big jersey, a half moon, with the group's fabrics on it.
   Units of a box 400 wide; the big jersey is 320 of them wide (`.as-fg-kit`), so the ends of the rope hang beside its body. */
const MOON = { w: 400, rx: 151, top: 166 };
/** How deep the half moon hangs: just under the hem for a few fabrics, deeper when the names need the room. */
const moonDepth = (count: number) => (count < 6 ? 206 : 248 + Math.max(0, count - 7) * 46);
/** The rope from its left end to its right end, and where `count` jerseys hang on it, equally far apart. */
function moon(count: number, depth: number) {
  const steps = 180;
  // A little squarer than an ellipse, to go around the hem.
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / (count < 6 ? 2.6 : 3.2));
  const line = Array.from({ length: steps + 1 }, (_, i): Point => {
    const a = Math.PI * (1 - i / steps);
    return [MOON.w / 2 + MOON.rx * bend(Math.cos(a)), MOON.top + depth * bend(Math.sin(a))];
  });
  const far = [0];
  for (let i = 1; i <= steps; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = far[steps];
  const gap = count > 1 ? Math.min(total / 3, total / (count - 1)) : 0;
  // Few fabrics stay under the jersey, many go up to the sleeves.
  const step = count > 1 && count < 7 ? Math.min(gap, total / (count + 0.4)) : gap;
  const spots = Array.from({ length: count }, (_, n) => {
    const want = total / 2 + (n - (count - 1) / 2) * step;
    return line[Math.max(0, far.findIndex((d) => d >= want - 1e-6))];
  });
  // The ends of the rope are tied to the sleeves.
  return { line: [[62, 150], ...line, [MOON.w - 62, 150]] as Point[], spots };
}

type Point = [number, number];
/** A twisted rope along a line of points: the line, and the slanted marks of the twist. */
function twist(line: Point[]) {
  const n = (v: number) => Math.round(v * 10) / 10;
  let marks = "";
  let next = 3;
  let far = 0;
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i - 1];
    const dx = line[i][0] - x, dy = line[i][1] - y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len, ty = dy / len;
    for (; next <= far + len; next += 5) {
      const px = x + tx * (next - far), py = y + ty * (next - far);
      marks += `M${n(px - tx * 1.8 + ty * 2.3)} ${n(py - ty * 1.8 - tx * 2.3)}L${n(px + tx * 1.8 - ty * 2.3)} ${n(py + ty * 1.8 + tx * 2.3)}`;
    }
    far += len;
  }
  return { line: `M${line.filter((_, i) => i % 3 === 0 || i === line.length - 1).map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`, marks };
}
function Rope({ points }: { points: Point[] }) {
  const { line, marks } = twist(points);
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={line} stroke="#5d3f0c" strokeWidth="6.4" />
      <path d={line} stroke="#e9bd4f" strokeWidth="4.8" />
      <path d={line} stroke="#ffedb5" strokeWidth="1.6" />
      <path d={marks} stroke="#8a5f14" strokeWidth="1.2" />
    </g>
  );
}

/** Hook over the crossbar and the shoulders of the hanger. */
function Hanger() {
  return (
    <svg viewBox="0 0 80 44" className="as-fg-hanger" aria-hidden focusable="false">
      <path d="M40 34V21q0-3 3-5 6-4 6-9 0-6-7.500-6T33 8" fill="none" stroke="#0b1118" strokeWidth="5" strokeLinecap="round" />
      <path d="M40 34V21q0-3 3-5 6-4 6-9 0-6-7.500-6T33 8" fill="none" stroke="#dfe5ea" strokeWidth="2.800" strokeLinecap="round" />
      <path d="M8 43Q38 37 40 30Q42 37 72 43" fill="none" stroke="#8a5a1f" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** What was left on the goal line after training. */
function Gear() {
  return (
    <div className="as-fg-gear" aria-hidden>
      <Ball className="as-fg-ball" />
      {/* Cones */}
      <svg viewBox="0 0 70 34" className="w-16" focusable="false">
        <path d="M2 32h30l-3-4H5zM10 28l5-22h4l5 22z" fill="#f26a1b" stroke="#7a2d04" strokeWidth="1.300" strokeLinejoin="round" />
        <path d="M12.200 19h9.600l1 4.500H11.200z" fill="#fff" />
        <path d="M38 32h30l-3-4H41zM46 28l5-22h4l5 22z" fill="#f26a1b" stroke="#7a2d04" strokeWidth="1.300" strokeLinejoin="round" />
        <path d="M48.200 19h9.600l1 4.500H47.200z" fill="#fff" />
      </svg>
      {/* Bat and cricket ball */}
      <svg viewBox="0 0 120 34" className="w-28" focusable="false">
        <path d="M4 20l31-3v8L4 25q-3-2.500 0-5z" fill="#1c2f6b" stroke="#0c1738" strokeWidth="1.200" />
        <path d="M35 16q4-3 12-3h44q7 0 7 8t-7 9H47q-8 0-12-4z" fill="#f0d6a3" stroke="#8a5a1f" strokeWidth="1.300" />
        <path d="M44 27.500h50" stroke="#bf8d49" strokeWidth="3" />
        <circle cx="110" cy="23" r="9" fill="#b51c2e" stroke="#5f0a16" strokeWidth="1.200" />
        <path d="M106 15.500q6 7 0 15" fill="none" stroke="#f6e2bd" strokeWidth="1.800" strokeDasharray="2 1.500" />
      </svg>
      {/* Shuttlecock */}
      <svg viewBox="0 0 40 34" className="w-9" focusable="false">
        <path d="M30 18.500L8 6 5 12l3 4-3 5 4 4-1 6 22-6z" fill="#fff" stroke="#5d6b78" strokeWidth="1.300" strokeLinejoin="round" />
        <path d="M8 16l22 4M9 25l21-3.500M17 11.500L16 29" fill="none" stroke="#5d6b78" />
        <path d="M30 17.500q8-1 8 4.200t-8 4.300z" fill="#f2c14e" stroke="#9a6b12" strokeWidth="1.200" />
      </svg>
      {/* Basketball */}
      <svg viewBox="0 0 40 40" className="w-10" focusable="false">
        <circle cx="20" cy="20" r="18" fill="#ef7d22" stroke="#6e3208" strokeWidth="1.800" />
        <path d="M20 2v36M2 20h36M8 7q10 13 0 26M32 7q-10 13 0 26" fill="none" stroke="#6e3208" strokeWidth="1.600" />
      </svg>
    </div>
  );
}

const orderUrl = (f: Fabric) => `/custom-jersey?fabric=${encodeURIComponent(f.slug)}#order`;

type Group = { key: string; name: string; text: string; fabrics: Fabric[] };

/** Every fabric of one price group: what it looks like, what it is, what it costs. */
function GroupDetails({ group, onLook, onClose }: { group: Group | null; onLook: (fabricId: string) => void; onClose: () => void }) {
  const { t, locale } = useT();
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-IN").format(n);
  return (
    <Dialog.Root open={!!group} onOpenChange={(open) => !open && onClose()}>
      {group && (
        <Dialog.Portal>
          {/* Above the chat bubble (2147483000), which covered the last order button on phones. */}
          <Dialog.Backdrop className="fixed inset-0 z-[2147483100] bg-black/75 backdrop-blur-sm" />
          <Dialog.Popup className="fixed z-[2147483100] inset-x-0 bottom-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 w-full sm:w-[calc(100%-3rem)] sm:max-w-3xl max-h-[88dvh] overflow-y-auto overscroll-contain bg-surface-card text-on-surface rounded-t-2xl sm:rounded-2xl shadow-2xl outline-none">
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 bg-surface-card border-b border-border-light p-4 sm:px-6">
              <div className="min-w-0">
                <Dialog.Title className="font-display text-xl font-bold leading-tight">{group.name}</Dialog.Title>
                {group.text && <p className="text-sm text-on-surface-variant">{group.text}</p>}
              </div>
              <Dialog.Close aria-label={t("home.gallery.close")} className="sp-ico sp-red shrink-0"><X className="w-5 h-5" /></Dialog.Close>
            </div>
            <ul className="grid sm:grid-cols-2 gap-3 p-4 sm:p-6">
              {group.fabrics.map((f) => {
                const row = f as unknown as Record<string, unknown>;
                const name = localized(row, "name", locale);
                const own = localized(row, "description", locale);
                const picture = fabricPicture(f);
                const low = lowestPrice(f);
                return (
                  <li key={f.id} className="flex gap-3 rounded-xl border border-border-light p-3">
                    {picture && (
                      <button type="button" onClick={() => onLook(f.id)} aria-label={t("home.fabric.zoom", { name })} className="relative w-28 h-28 shrink-0 rounded-lg overflow-hidden bg-surface-subtle cursor-zoom-in">
                        <img src={picture.thumb} alt={t("customJersey.fabric.pictureOf", { name })} width={112} height={112} className="w-full h-full object-cover" />
                        <span className="absolute right-1.5 bottom-1.5 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center"><ZoomIn className="w-4 h-4" /></span>
                      </button>
                    )}
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <h4 className="font-bold leading-tight">{name}</h4>
                      {own && <p className="text-xs text-on-surface-variant">{own}</p>}
                      <p className="text-sm tabular-nums">
                        {t("home.fabric.unit")} <b>{formatMoney(f.price_per_piece, locale)}</b>
                        {low.from > 1 && <span className="block">{t("home.fabric.unitQty", { n: num(low.from), price: formatMoney(low.price, locale) })}</span>}
                      </p>
                      <a href={orderUrl(f)} className="sp-btn sp-jersey mt-auto min-h-11 px-3 text-xs font-bold inline-flex items-center justify-center text-center">{t("home.fabric.order")}</a>
                    </div>
                  </li>
                );
              })}
            </ul>
            {group.fabrics.some((f) => fabricPicture(f)?.drawn) && <p className="px-4 sm:px-6 pb-5 text-xs text-on-surface-variant">{t("customJersey.fabric.drawn")}</p>}
          </Dialog.Popup>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}

export function FabricGoal({ fabrics }: { fabrics: Fabric[] }) {
  const { t, locale } = useT();
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-IN").format(n);
  const groups: Group[] = [...FABRIC_CATEGORIES, null]
    .map((c) => ({
      key: c ?? "other",
      name: t(c ? `customJersey.fabric.cat.${c}.name` : "home.fabric.others"),
      text: c ? t(`customJersey.fabric.cat.${c}.text`) : "",
      fabrics: fabrics.filter((f) => (FABRIC_CATEGORIES.find((x) => x === f.category) ?? null) === c),
    }))
    .filter((g) => g.fabrics.length > 0);
  const [open, setOpen] = useState<string | null>(null);
  /** The fabric in the zoom view, and whether closing it goes back to the group's window. */
  const [look, setLook] = useState<{ id: string; back: string | null } | null>(null);
  const lookGroup = groups.find((g) => g.fabrics.some((f) => f.id === look?.id));
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "600px" });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);
  /** One price, or "from" the lowest when the fabrics of a group differ. */
  const priceOf = (prices: number[]) => {
    const price = formatMoney(Math.min(...prices), locale);
    return Math.max(...prices) > Math.min(...prices) ? t("home.fabric.from", { price }) : price;
  };
  const nameOf = (f: Fabric) => localized(f as unknown as Record<string, unknown>, "name", locale);
  /** The price for many pieces: what most fabrics of the group cost, and the one that costs less or more by name.
      More than one exception: lowest–highest. */
  const manyOf = (list: Fabric[]) => {
    const prices = list.map((f) => lowestPrice(f).price);
    const usual = [...prices].sort((a, b) => prices.filter((p) => p === b).length - prices.filter((p) => p === a).length)[0];
    const others = list.filter((_, i) => prices[i] !== usual);
    if (others.length > 1 || (others.length === 1 && list.length < 3)) {
      return { price: `${formatMoney(Math.min(...prices), locale)}–${num(Math.max(...prices))}`, other: null };
    }
    return { price: formatMoney(usual, locale), other: others[0] ? `${nameOf(others[0])} ${formatMoney(lowestPrice(others[0]).price, locale)}` : null };
  };
  /** Fabrics in the groups above, so the colours go on from group to group. */
  const before = (i: number) => groups.slice(0, i).reduce((sum, g) => sum + g.fabrics.length, 0);
  return (
    <>
      <div className="as-fg" id="fabric-goal" ref={box}>
        <ul style={{ "--cols": groups.length } as CSSProperties}>
          {groups.map((g, i) => {
            const price = priceOf(g.fabrics.map((f) => f.price_per_piece));
            const from = Math.max(...g.fabrics.map((f) => lowestPrice(f).from));
            const many = manyOf(g.fabrics);
            const depth = moonDepth(g.fabrics.length);
            const { line, spots } = moon(g.fabrics.length, depth);
            /** Room for a jersey with two lines of name on the lowest point of the rope. */
            const boxH = MOON.top + depth + 98;
            return (
              <li key={g.key}>
                <div className="as-fg-set" style={{ "--box": `${MOON.w} / ${boxH}` } as CSSProperties}>
                  <svg className="as-fg-rope" viewBox={`0 0 ${MOON.w} ${boxH}`} aria-hidden focusable="false">
                    <Rope points={line} />
                  </svg>
                  <div className="as-fg-kit">
                    <Hanger />
                    <Shirt fabric={g.fabrics[0]} id={`fg${i}`} colour={COLOURS[i % COLOURS.length]} near={near} />
                    <div className="as-fg-back">
                      <h3 data-long={g.name.length > 15 || undefined}>{g.name}</h3>
                      {/* How many pieces and what one costs: the two things shoppers look for (owner). */}
                      <dl>
                        <div>
                          <dt>{t("home.fabric.onePiece")}</dt>
                          <dd data-long={price.length > 5 || undefined}>{price}</dd>
                        </div>
                        {from > 1 && (
                          <div>
                            <dt>{t("home.fabric.manyPieces", { n: num(from) })}</dt>
                            <dd data-long={many.price.length > 5 || undefined}>{many.price}</dd>
                          </div>
                        )}
                      </dl>
                      {from > 1 && many.other && <small>{many.other}</small>}
                    </div>
                  </div>
                  <ul>
                    {g.fabrics.map((f, n) => (
                      <li key={f.id} style={{ "--x": `${(spots[n][0] / MOON.w) * 100}%`, "--y": `${(spots[n][1] / boxH) * 100}%` } as CSSProperties}>
                        {/* Tapping a small jersey zooms into its weave; without a picture it opens the group. */}
                        <button type="button" onClick={() => (fabricPicture(f) ? setLook({ id: f.id, back: null }) : setOpen(g.key))} aria-haspopup="dialog" aria-label={t("home.fabric.zoom", { name: nameOf(f) })}>
                          <span className="as-fg-mini">
                            <MiniShirt id={`fgm${i}-${n}`} cloth={near ? fabricPicture(f)?.thumb : undefined} colour={MINI[(before(i) + n) % MINI.length]} />
                            <ZoomIn aria-hidden />
                          </span>
                          {nameOf(f)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                <span aria-hidden className="sp-btn sp-board">{t("home.fabric.details")}</span>
                {/* The whole jersey is the button. */}
                <button type="button" onClick={() => setOpen(g.key)} aria-haspopup="dialog" aria-label={`${g.name}: ${t("home.fabric.details")}`} />
              </li>
            );
          })}
        </ul>
        <Gear />
      </div>
      <GroupDetails group={groups.find((g) => g.key === open) ?? null} onLook={(id) => { setLook({ id, back: open }); setOpen(null); }} onClose={() => setOpen(null)} />
      {look && lookGroup && (
        <FabricViewer
          fabrics={lookGroup.fabrics.flatMap((f) => {
            const picture = fabricPicture(f);
            const text = localized(f as unknown as Record<string, unknown>, "description", locale) || lookGroup.text;
            return picture ? [{ id: f.id, name: nameOf(f), text, price: t("customJersey.fabric.perPiece", { price: formatMoney(f.price_per_piece, locale) }), picture }] : [];
          })}
          openId={look.id}
          chosenId={null}
          chooseLabel={t("home.fabric.order")}
          zoom={2.5}
          onOpen={(id) => setLook({ ...look, id })}
          onChoose={(id) => {
            const f = lookGroup.fabrics.find((x) => x.id === id);
            if (f) window.location.assign(orderUrl(f));
          }}
          onClose={() => { setOpen(look.back); setLook(null); }}
        />
      )}
    </>
  );
}
