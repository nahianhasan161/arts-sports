"use client";

import { useMemo, type CSSProperties } from "react";
import { code128, qrMatrix } from "@/lib/pos/codes";

/** A Code 128 barcode. Renders nothing when the text cannot be encoded. */
export function Barcode({ value, height = 40, className, style }: { value: string; height?: number; className?: string; style?: CSSProperties }) {
  const bars = useMemo(() => code128(value), [value]);
  if (!bars) return null;
  return (
    <svg viewBox={`0 0 ${bars.width} ${height}`} preserveAspectRatio="none" className={className} style={style} role="img" aria-label={value}>
      <rect width={bars.width} height={height} fill="#fff" />
      {bars.rects.map((r, i) => (
        <rect key={i} x={r.x} y={0} width={r.w} height={height} fill="#000" />
      ))}
    </svg>
  );
}

/** A QR code. `quiet` = white border in modules (labels pass 0 and keep the space with their own padding, so edges line up). */
export function QrCode({ value, size = 96, quiet = 2, className, style }: { value: string; size?: number; quiet?: number; className?: string; style?: CSSProperties }) {
  const qr = useMemo(() => qrMatrix(value), [value]);
  const box = qr.size + quiet * 2;
  return (
    <svg viewBox={`${-quiet} ${-quiet} ${box} ${box}`} width={size} height={size} className={className} style={style} shapeRendering="crispEdges" role="img" aria-label="QR">
      <rect x={-quiet} y={-quiet} width={box} height={box} fill="#fff" />
      <path d={qr.path} fill="#000" />
    </svg>
  );
}
