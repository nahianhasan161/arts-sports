"use client";

import { useRef, useState } from "react";
import type { CropArea } from "@/lib/dtf/client";

export interface PhotoBox {
  key: string;
  label: string;
  area: CropArea;
  tone: "piece" | "element" | "hole";
}

const TONE = { piece: "border-sky-400", element: "border-fuchsia-400", hole: "border-slate-300 border-dashed" } as const;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const has = (a: CropArea, p: { x: number; y: number }) => p.x >= a.x && p.x <= a.x + a.width && p.y >= a.y && p.y <= a.y + a.height;

/** The photo with all its boxes. Tap a box to choose it; drag to draw the chosen one again. */
export function PhotoBoxes({ src, alt, boxes, chosen, onChoose, onDraw, disabled }: {
  src: string;
  alt: string;
  boxes: PhotoBox[];
  chosen: string;
  onChoose: (key: string) => void;
  onDraw: (area: CropArea) => void;
  disabled: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<CropArea | null>(null);

  const at = (e: React.PointerEvent) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const areaTo = (p: { x: number; y: number }): CropArea => {
    const s = start.current!;
    return { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), width: Math.abs(p.x - s.x), height: Math.abs(p.y - s.y) };
  };

  return (
    <div className="flex justify-center rounded-lg bg-surface-subtle p-2">
      <div
        ref={frame}
        className={`relative touch-none select-none overflow-hidden ${disabled ? "" : "cursor-crosshair"}`}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = at(e);
        }}
        onPointerMove={(e) => start.current && setDrag(areaTo(at(e)))}
        onPointerUp={(e) => {
          if (!start.current) return;
          const p = at(e);
          const a = areaTo(p);
          start.current = null;
          setDrag(null);
          if (a.width > 0.015 && a.height > 0.015) {
            if (chosen) onDraw(a);
            return;
          }
          // A logo lies inside a piece: the smallest box under the finger wins.
          const under = boxes.filter((b) => has(b.area, p)).sort((x, y) => x.area.width * x.area.height - y.area.width * y.area.height);
          onChoose(under[0]?.key ?? "");
        }}
        onPointerCancel={() => {
          start.current = null;
          setDrag(null);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file, shown before any upload */}
        <img src={src} alt={alt} draggable={false} className="block max-h-[52vh] max-w-full" />
        {boxes.map((b) => {
          const on = b.key === chosen;
          const a = on && drag ? drag : b.area;
          return (
            <div
              key={b.key}
              className={`pointer-events-none absolute border-2 ${on ? "z-10 border-accent-gold bg-accent-gold/15" : TONE[b.tone]}`}
              style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.width * 100}%`, height: `${a.height * 100}%` }}
            >
              {(on || b.tone === "piece") && <span className="absolute left-0 top-0 max-w-full truncate bg-black/70 px-1 text-[10px] font-semibold leading-4 text-white">{b.label}</span>}
            </div>
          );
        })}
        {drag && chosen && !boxes.some((b) => b.key === chosen) && (
          <div className="pointer-events-none absolute border-2 border-accent-gold bg-accent-gold/15" style={{ left: `${drag.x * 100}%`, top: `${drag.y * 100}%`, width: `${drag.width * 100}%`, height: `${drag.height * 100}%` }} />
        )}
      </div>
    </div>
  );
}
