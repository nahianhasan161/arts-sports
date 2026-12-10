"use client";

import { useRef, useState } from "react";
import type { CropArea } from "@/lib/dtf/client";

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** The picture with a box the person drags over the part to use. A plain tap clears the box. */
export function CropPicture({ src, alt, area, onChange, disabled }: { src: string; alt: string; area: CropArea | null; onChange: (a: CropArea | null) => void; disabled: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<CropArea | null>(null);

  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const areaTo = (p: { x: number; y: number }): CropArea => {
    const s = start.current!;
    return { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), width: Math.abs(p.x - s.x), height: Math.abs(p.y - s.y) };
  };
  const shown = drag ?? area;

  return (
    <div className="flex justify-center rounded-lg bg-surface-subtle p-2">
      <div
        ref={box}
        className={`relative touch-none select-none overflow-hidden ${disabled ? "" : "cursor-crosshair"}`}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = at(e);
        }}
        onPointerMove={(e) => start.current && setDrag(areaTo(at(e)))}
        onPointerUp={(e) => {
          if (!start.current) return;
          const a = areaTo(at(e));
          start.current = null;
          setDrag(null);
          onChange(a.width > 0.03 && a.height > 0.03 ? a : null);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDrag(null);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file, shown before any upload */}
        <img src={src} alt={alt} draggable={false} className="block max-h-[46vh] max-w-full" />
        {shown && (
          <div
            className="pointer-events-none absolute border-2 border-accent-gold shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
            style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.width * 100}%`, height: `${shown.height * 100}%` }}
          />
        )}
      </div>
    </div>
  );
}
