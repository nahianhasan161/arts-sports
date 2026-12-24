"use client";

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Check, ChevronLeft, ChevronRight, Info, X, ZoomIn, ZoomOut } from "lucide-react";
import { useT } from "@/i18n/client";
import type { FabricPicture } from "@/lib/custom-jersey/fabric-pictures";

/**
 * Big view of a fabric's weave: zoom with the buttons, the wheel, a pinch or a double tap, drag to
 * look around, arrows for the next fabric, and a button to choose it for the order.
 */

export interface FabricView {
  id: string;
  name: string;
  text: string;
  price: string;
  picture: FabricPicture;
}

const MAX = 5;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
type View = { s: number; x: number; y: number };
const WHOLE: View = { s: 1, x: 0, y: 0 };

/** The picture fills the frame; x and y are the shift of its middle in pixels. */
function ZoomPane({ src, thumb, alt, zoom = 1 }: { src: string; thumb: string; alt: string; zoom?: number }) {
  const { t } = useT();
  const pane = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ ...WHOLE, s: zoom });
  const [held, setHeld] = useState(false);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef({ at: 0, x: 0, y: 0 });

  /** Zoom by `factor` around a point of the screen (the middle when left out), and move by dx, dy. */
  const change = useCallback((factor: number, at?: { x: number; y: number }, dx = 0, dy = 0) => {
    const box = pane.current?.getBoundingClientRect();
    if (!box) return;
    const px = at ? at.x - box.left - box.width / 2 : 0;
    const py = at ? at.y - box.top - box.height / 2 : 0;
    setView((v) => {
      const s = clamp(v.s * factor, 1, MAX);
      const k = s / v.s;
      const mx = ((s - 1) * box.width) / 2;
      const my = ((s - 1) * box.height) / 2;
      return { s, x: clamp(px - (px - v.x) * k + dx, -mx, mx), y: clamp(py - (py - v.y) * k + dy, -my, my) };
    });
  }, []);

  // React's onWheel is passive, so the page behind would scroll.
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      change(Math.exp(-clamp(e.deltaY, -60, 60) * 0.006), { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [change]);

  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setHeld(true);
    if (fingers.current.size > 1) {
      lastTap.current.at = 0;
      return;
    }
    const tap = lastTap.current;
    if (e.timeStamp - tap.at < 300 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30) {
      if (view.s > 1.05) setView(WHOLE);
      else change(2.5, { x: e.clientX, y: e.clientY });
      tap.at = 0;
    } else lastTap.current = { at: e.timeStamp, x: e.clientX, y: e.clientY };
  };
  const move = (e: React.PointerEvent) => {
    const before = fingers.current.get(e.pointerId);
    if (!before) return;
    const now = { x: e.clientX, y: e.clientY };
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, now);
    if (!other) return change(1, undefined, now.x - before.x, now.y - before.y);
    const spread = (p: { x: number; y: number }) => Math.max(10, Math.hypot(p.x - other.x, p.y - other.y));
    change(spread(now) / spread(before), { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 }, (now.x - before.x) / 2, (now.y - before.y) / 2);
  };
  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size === 0) setHeld(false);
  };

  const round = "w-11 h-11 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/80 disabled:opacity-40";
  return (
    <>
      <div
        ref={pane}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className={`absolute inset-0 overflow-hidden touch-none select-none ${view.s > 1 ? (held ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in"}`}
        // The small crop is already loaded: something to see until the big picture is there.
        style={{ backgroundImage: `url("${thumb}")`, backgroundSize: "cover", backgroundPosition: "center" }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className={`w-full h-full object-cover ${held ? "" : "transition-transform duration-150"}`}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
        />
      </div>
      <div className="absolute bottom-3 right-3 flex gap-2">
        <button type="button" onClick={() => change(1 / 1.6)} disabled={view.s <= 1} aria-label={t("customJersey.fabric.zoomOut")} className={round}><ZoomOut className="w-5 h-5" /></button>
        <button type="button" onClick={() => change(1.6)} disabled={view.s >= MAX} aria-label={t("customJersey.fabric.zoomIn")} className={round}><ZoomIn className="w-5 h-5" /></button>
      </div>
    </>
  );
}

export function FabricViewer({ fabrics, openId, chosenId, onOpen, onChoose, onClose, chooseLabel, zoom }: {
  fabrics: FabricView[];
  /** The fabric shown; null = closed. */
  openId: string | null;
  chosenId: string | null;
  onOpen: (id: string) => void;
  onChoose: (id: string) => void;
  onClose: () => void;
  /** The button's text where choosing leads somewhere else (home page: to the order form). */
  chooseLabel?: string;
  /** How far in a fabric opens; 1 = the whole picture. */
  zoom?: number;
}) {
  const { t } = useT();
  const index = fabrics.findIndex((f) => f.id === openId);
  const f = fabrics[index];
  const go = (step: number) => onOpen(fabrics[(index + step + fabrics.length) % fabrics.length].id);
  return (
    <Dialog.Root open={Boolean(f)} onOpenChange={(open) => !open && onClose()}>
      {f && (
        <Dialog.Portal>
          {/* Above the chat bubble (2147483000), which covered the zoom buttons. */}
          <Dialog.Backdrop className="fixed inset-0 z-[2147483100] bg-black/75 backdrop-blur-sm" />
          <Dialog.Popup
            onKeyDown={(e) => {
              if (fabrics.length < 2) return;
              if (e.key === "ArrowRight") go(1);
              if (e.key === "ArrowLeft") go(-1);
            }}
            className="fixed z-[2147483100] inset-x-0 bottom-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 w-full sm:w-[calc(100%-3rem)] sm:max-w-4xl max-h-[94dvh] overflow-y-auto bg-surface-card text-on-surface rounded-t-2xl sm:rounded-2xl shadow-2xl grid md:grid-cols-[1.5fr_1fr] outline-none"
          >
            <div className="relative h-[58dvh] md:h-[min(80dvh,36rem)] bg-surface-subtle">
              {/* A new fabric starts at the first zoom again. */}
              <ZoomPane key={f.id} zoom={zoom} src={f.picture.src} thumb={f.picture.thumb} alt={t("customJersey.fabric.pictureOf", { name: f.name })} />
              {fabrics.length > 1 && (
                <>
                  <button type="button" onClick={() => go(-1)} aria-label={t("home.gallery.prev")} className="sp-ico sp-football sp-lg absolute left-2 top-1/2 -translate-y-1/2"><ChevronLeft className="w-5 h-5" /></button>
                  <button type="button" onClick={() => go(1)} aria-label={t("home.gallery.next")} className="sp-ico sp-football sp-lg absolute right-2 top-1/2 -translate-y-1/2"><ChevronRight className="w-5 h-5" /></button>
                </>
              )}
            </div>
            <div className="p-4 sm:p-6 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex flex-col gap-1">
                  <Dialog.Title className="font-display text-2xl font-bold leading-tight">{f.name}</Dialog.Title>
                  <span className="text-sm font-bold tabular-nums">{f.price}</span>
                </div>
                <Dialog.Close aria-label={t("home.gallery.close")} className="sp-ico sp-red shrink-0"><X className="w-5 h-5" /></Dialog.Close>
              </div>
              {f.text && <p className="text-sm text-on-surface-variant">{f.text}</p>}
              <p className="text-xs text-text-muted">{t("customJersey.fabric.zoomHint")}</p>
              {f.picture.drawn && (
                <p className="flex items-start gap-2 text-xs text-on-surface-variant bg-accent-gold/10 border border-accent-gold/25 rounded-xl p-3">
                  <Info className="w-4 h-4 text-gold-ink shrink-0" />
                  {t("customJersey.fabric.drawn")}
                </p>
              )}
              <button type="button" onClick={() => onChoose(f.id)} className="sp-btn sp-jersey mt-auto h-12 text-sm font-bold inline-flex items-center justify-center gap-2">
                {f.id === chosenId && <Check className="w-4 h-4" />}
                {f.id === chosenId ? t("customJersey.fabric.chosen") : (chooseLabel ?? t("customJersey.fabric.choose"))}
              </button>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
