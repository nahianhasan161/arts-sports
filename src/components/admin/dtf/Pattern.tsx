"use client";

import { useT } from "@/i18n/client";
import { field } from "@/components/admin/pos/api";
import { PATTERN_DPI, cmToPx } from "@/lib/dtf/pixels";

/** The fabric piece a jersey pattern is made for, as typed. */
export interface PieceText {
  width: string;
  height: string;
}

const MIN_CM = 10;
const MAX_CM = 120;

/** Both sides in cm, or null while one is missing or out of range (or the piece is too narrow for the AI). */
export function pieceOf(p: PieceText): { width: number; height: number } | null {
  const width = Number(p.width);
  const height = Number(p.height);
  const ok = (n: number) => Number.isFinite(n) && n >= MIN_CM && n <= MAX_CM;
  if (!ok(width) || !ok(height)) return null;
  const ratio = width / height;
  return ratio >= 0.25 && ratio <= 4 ? { width, height } : null;
}

export function PieceSize({ piece, onChange, disabled }: { piece: PieceText; onChange: (p: PieceText) => void; disabled: boolean }) {
  const { t, locale } = useT();
  const size = pieceOf(piece);
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US").format(n);
  const side = (key: keyof PieceText, label: string) => (
    <label className="flex items-center gap-1.5 text-sm text-text-muted">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={MIN_CM}
        max={MAX_CM}
        value={piece[key]}
        disabled={disabled}
        onChange={(e) => onChange({ ...piece, [key]: e.target.value })}
        className={`${field} !w-20 tabular-nums`}
      />
    </label>
  );
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold text-on-surface">{t("admin.dtf.piece")}</p>
      <div className="flex flex-wrap items-center gap-3">
        {side("width", t("admin.dtf.pieceW"))}
        {side("height", t("admin.dtf.pieceH"))}
      </div>
      <p className={`text-xs ${size ? "text-text-muted" : "text-red-600 dark:text-red-400"}`}>
        {size
          ? t("admin.dtf.pieceHint", { pw: num(cmToPx(size.width, PATTERN_DPI)), ph: num(cmToPx(size.height, PATTERN_DPI)) })
          : t("admin.dtf.pieceBad", { min: num(MIN_CM), max: num(MAX_CM) })}
      </p>
    </div>
  );
}

/** The pattern cut to the piece's shape, as the file will be. */
export function PatternResult({ src, piece, mirror }: { src: string; piece: { width: number; height: number }; mirror: boolean }) {
  const { t } = useT();
  return (
    // eslint-disable-next-line @next/next/no-img-element -- made by the AI just now, not stored
    <img
      src={src}
      alt={t("admin.dtf.result")}
      className={`block max-w-full object-cover ${mirror ? "-scale-x-100" : ""}`}
      style={{ aspectRatio: `${piece.width} / ${piece.height}`, width: `min(100%, calc(46vh * ${piece.width / piece.height}))` }}
    />
  );
}
