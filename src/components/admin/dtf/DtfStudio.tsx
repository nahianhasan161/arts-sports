"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Download, Eraser, ImagePlus, Loader2, RefreshCw, Sparkles, Undo2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { api, btnGhost, btnPrimary, card, field } from "@/components/admin/pos/api";
import { usePasteDrop } from "@/components/custom-jersey/usePasteDrop";
import { DtfWorker, RedrawError, readPixels, redraw, type CropArea, type CutReply, type PrintReply, type RedrawInfo } from "@/lib/dtf/client";
import { CM_PER_INCH, FILM_WIDTH_CM, MAX_PRINT_PIXELS, PATTERN_DPI, borderColour, printSize, type CutOptions, type Pixels } from "@/lib/dtf/pixels";
import type { RedrawQuality } from "@/lib/dtf/redraw";
import { CropPicture } from "./CropPicture";
import { Line } from "./Line";
import { PatternResult, PieceSize, pieceOf } from "./Pattern";

/**
 * DTF print file: photo or logo in, transparent 300 DPI PNG out.
 * "Photo of a print": the free AI redraws the design on a plain colour first
 * (POST /api/admin/dtf/redraw). Everything else (background, size, checks, the
 * PNG) runs in this browser, so it costs nothing and nothing is uploaded.
 * "Jersey pattern": the AI drops the logos and gives the fabric design, for sublimation.
 */

type Kind = "ai" | "pattern" | "ready";

/** The AI draws on a strong colour the design does not have: it can go everywhere. */
const AI_CUT: CutOptions = { tolerance: 75, everywhere: true, taps: [] };
/** A logo on white paper: white inside the logo has to stay. */
const READY_CUT: CutOptions = { tolerance: 30, everywhere: false, taps: [] };

const KIND_TEXT = {
  ai: ["admin.dtf.kindAi", "admin.dtf.kindAiHint"],
  pattern: ["admin.dtf.kindPattern", "admin.dtf.kindPatternHint"],
  ready: ["admin.dtf.kindReady", "admin.dtf.kindReadyHint"],
} as const;

const SIZES = [
  { id: "chest", cm: 9 },
  { id: "a4", cm: 20 },
  { id: "a3", cm: 28 },
  { id: "back", cm: 35 },
] as const;

/** Shirt colours to look at the design on; not part of the file. */
const SHIRTS = ["#ffffff", "#111111", "#14213d", "#b91c1c", "#166534", "#facc15"];
const CHECKER = "repeating-conic-gradient(rgb(148 163 184 / 0.45) 0% 25%, rgb(255 255 255) 0% 50%) 50% / 18px 18px";

const LOW_DPI = 100;
const THIN_SHARE = 0.001;
const SOFT_SHARE = 0.03;

export default function DtfStudio() {
  const { t, locale } = useT();
  const input = useRef<HTMLInputElement>(null);
  const worker = useRef<DtfWorker | null>(null);
  /** Goes up with every new job; an answer to an older one is dropped. */
  const job = useRef(0);
  const slider = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [area, setArea] = useState<CropArea | null>(null);
  const [kind, setKind] = useState<Kind>("ai");
  const [quality, setQuality] = useState<RedrawQuality>("fast");
  const [notes, setNotes] = useState("");
  const [info, setInfo] = useState<RedrawInfo | null>(null);

  const [busy, setBusy] = useState<"" | "drawing" | "cutting" | "making">("");
  const [error, setError] = useState("");
  const [cut, setCut] = useState<(CutReply & { url: string; kind: Kind }) | null>(null);
  const [pattern, setPattern] = useState<{ art: Blob; url: string } | null>(null);
  const [piece, setPiece] = useState({ width: "55", height: "75" });
  const [mirror, setMirror] = useState(false);
  const [options, setOptions] = useState<CutOptions>(AI_CUT);
  const [tapping, setTapping] = useState(false);
  const [width, setWidth] = useState("28");
  const [thin, setThin] = useState(0);
  const [shirt, setShirt] = useState("");

  const num = useCallback((n: number, digits = 0) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US", { maximumFractionDigits: digits }).format(n), [locale]);

  const loadInfo = useCallback(() => api<RedrawInfo>("/api/admin/dtf/redraw").then((r) => r.ok && setInfo(r.data)), []);
  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  useEffect(() => () => {
    worker.current?.close();
    worker.current = null;
    if (slider.current) clearTimeout(slider.current);
  }, []);
  useEffect(() => () => URL.revokeObjectURL(photoUrl), [photoUrl]);
  const cutUrl = cut?.url ?? "";
  useEffect(() => () => URL.revokeObjectURL(cutUrl), [cutUrl]);
  const patternUrl = pattern?.url ?? "";
  useEffect(() => () => URL.revokeObjectURL(patternUrl), [patternUrl]);
  const pieceCm = pieceOf(piece);

  const pick = (files: File[]) => {
    const f = files.find((x) => x.type.startsWith("image/"));
    if (!f) {
      if (files.length) setError(t("admin.dtf.errFile"));
      return;
    }
    job.current++;
    setFile(f);
    setPhotoUrl(URL.createObjectURL(f));
    setArea(null);
    setCut(null);
    setPattern(null);
    setBusy("");
    setError("");
    setTapping(false);
    // A vector file is always a ready design.
    if (f.type === "image/svg+xml") setKind("ready");
  };
  const { dragging, dropProps } = usePasteDrop(pick, busy === "");

  const runCut = async (id: number, opts: CutOptions, from: Kind, pixels?: Pixels) => {
    setBusy("cutting");
    worker.current ??= new DtfWorker();
    const r = await worker.current.cut(opts, pixels);
    if (id !== job.current) return;
    setPattern(null);
    setCut({ ...r, url: r.preview ? URL.createObjectURL(r.preview) : "", kind: from });
    setOptions(opts);
    setBusy("");
  };

  const make = async () => {
    if (!file || busy) return;
    const id = ++job.current;
    const from = kind;
    setError("");
    setTapping(false);
    try {
      if (from === "pattern") {
        if (!pieceCm) return;
        setBusy("drawing");
        const { art } = await redraw(file, area, { quality, notes, mode: "pattern", ratio: pieceCm.width / pieceCm.height });
        void loadInfo();
        if (id !== job.current) return;
        setCut(null);
        setPattern({ art, url: URL.createObjectURL(art) });
        setBusy("");
        return;
      }
      let pixels: Pixels;
      let opts: CutOptions = READY_CUT;
      if (from === "ai") {
        setBusy("drawing");
        const { art, key } = await redraw(file, area, { quality, notes, mode: "print" });
        void loadInfo();
        pixels = await readPixels(art);
        // Sometimes the AI leaves white or grey behind the design instead of the colour asked for.
        const edge = borderColour(pixels);
        if (Math.hypot(edge[0] - key[0], edge[1] - key[1], edge[2] - key[2]) < 140) opts = AI_CUT;
      } else {
        setBusy("cutting");
        pixels = await readPixels(file, area);
      }
      if (id !== job.current) return;
      await runCut(id, opts, from, pixels);
    } catch (err) {
      if (id !== job.current) return;
      setBusy("");
      if (err instanceof RedrawError) {
        setError(t(err.status === 429 ? "admin.dtf.errLimit" : err.status === 503 ? "admin.dtf.errOff" : err.status === 451 ? "admin.dtf.errFlagged" : err.status === 422 ? "admin.dtf.errRefused" : err.status === 0 ? "admin.dtf.errFile" : "admin.dtf.errAi"));
      } else if (err instanceof TypeError) {
        setError(t("admin.dtf.errAi")); // fetch failed: no connection
      } else {
        setError(t("admin.dtf.errFile"));
      }
    }
  };

  /** Same picture, other background settings: no AI needed. */
  const recut = (opts: CutOptions, wait = 0) => {
    if (!cut) return;
    const from = cut.kind;
    setOptions(opts);
    if (slider.current) clearTimeout(slider.current);
    slider.current = setTimeout(() => {
      const id = ++job.current;
      runCut(id, opts, from).catch(() => {
        if (id !== job.current) return;
        setBusy("");
        setError(t("admin.dtf.errMake"));
      });
    }, wait);
  };

  const onTap = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!tapping || busy || !cut?.bounds) return;
    const r = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    const b = cut.bounds;
    recut({ ...options, taps: [...options.taps, { x: (b.x + fx * b.width) / cut.sourceWidth, y: (b.y + fy * b.height) / cut.sourceHeight }] });
  };

  // ---- size and checks ----
  const cm = Number(width);
  const cmOk = Number.isFinite(cm) && cm >= 1 && cm <= FILM_WIDTH_CM;
  const size = cut?.bounds && cmOk ? printSize(cut.bounds, cm) : null;
  const tooBig = size !== null && size.width * size.height > MAX_PRINT_PIXELS;

  useEffect(() => {
    if (!cut?.bounds || !cmOk) return;
    let live = true;
    const timer = setTimeout(() => {
      worker.current?.check(cm).then((v) => live && setThin(v)).catch(() => {});
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [cut, cm, cmOk]);

  const warnings = useMemo(() => {
    if (!cut?.bounds || !cmOk) return [];
    const dpi = Math.round(cut.bounds.width / (cm / CM_PER_INCH));
    const out: string[] = [];
    if (dpi < LOW_DPI) out.push(t("admin.dtf.lowRes", { dpi: num(dpi) }));
    if (thin > THIN_SHARE) out.push(t("admin.dtf.thin"));
    if (cut.softShare > SOFT_SHARE) out.push(t("admin.dtf.soft"));
    return out;
  }, [cut, cm, cmOk, thin, t, num]);

  const download = async () => {
    if (busy) return;
    const id = job.current;
    let make: (() => Promise<PrintReply>) | null = null;
    let tag = "";
    if (pattern && pieceCm) {
      const { width: w, height: h } = pieceCm;
      make = async () => {
        const px = await readPixels(pattern.art);
        worker.current ??= new DtfWorker();
        return worker.current.pattern(px, w, h, mirror);
      };
      tag = `${w}x${h}cm-${PATTERN_DPI}dpi${mirror ? "-mirror" : ""}`;
    } else if (worker.current && size && !tooBig) {
      const w = worker.current;
      make = () => w.print(cm);
      tag = `${cm}x${Number(size.heightCm.toFixed(1))}cm-300dpi`;
    }
    if (!make) return;
    setBusy("making");
    setError("");
    try {
      const r = await make();
      if (id !== job.current) return;
      const name = (file?.name ?? "design").replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "design";
      const url = URL.createObjectURL(r.file);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${pattern ? "pattern" : "dtf"}-${name}-${tag}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      if (id === job.current) setError(t("admin.dtf.errMake"));
    } finally {
      if (id === job.current) setBusy("");
    }
  };

  const leftText = (q: RedrawQuality) => {
    if (!info?.on) return "";
    const n = Math.floor(info.left / info.cost[q]);
    return n > 0 ? t("admin.dtf.left", { n: num(n) }) : t("admin.dtf.none");
  };
  /** This kind has a drawing already: the button draws another one. */
  const drawn = (kind === "pattern" && pattern !== null) || (kind === "ai" && cut?.kind === "ai");
  const choice = (on: boolean) =>
    `rounded-lg border p-3 text-left transition-colors ${on ? "border-accent-gold bg-accent-gold/10" : "border-border-light bg-surface-card hover:bg-surface-subtle"}`;

  return (
    <div className="space-y-4" {...dropProps}>
      <p className="text-sm text-text-muted max-w-3xl">{t("admin.dtf.intro")}</p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          pick(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          {error}
        </p>
      )}

      {!file ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className={`w-full rounded-xl border-2 border-dashed px-4 py-16 text-center transition-colors ${dragging ? "border-accent-gold bg-accent-gold/10" : "border-border-light bg-surface-card hover:bg-surface-subtle"}`}
        >
          <ImagePlus className="mx-auto h-10 w-10 text-text-muted" />
          <span className="mt-3 block font-semibold text-on-surface">{t("admin.dtf.upload")}</span>
          <span className="mt-1 block text-sm text-text-muted">{t("admin.dtf.uploadHint")}</span>
        </button>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 items-start">
          {/* ---------- the picture ---------- */}
          <section className={`${card} p-4 space-y-4 ${dragging ? "ring-2 ring-accent-gold" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-on-surface">{t("admin.dtf.original")}</h2>
              <button type="button" className={btnGhost} disabled={busy !== ""} onClick={() => input.current?.click()}>
                <ImagePlus className="h-4 w-4" />
                {t("admin.dtf.change")}
              </button>
            </div>
            <CropPicture src={photoUrl} alt={t("admin.dtf.original")} area={area} onChange={setArea} disabled={busy !== ""} />
            <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
              <span className="flex-1 min-w-[200px]">{t(kind === "pattern" ? "admin.dtf.cropPattern" : "admin.dtf.cropHint")}</span>
              {area && (
                <button type="button" className="font-semibold text-gold-ink underline" disabled={busy !== ""} onClick={() => setArea(null)}>
                  {t("admin.dtf.cropAll")}
                </button>
              )}
            </div>

            <fieldset className="space-y-2" disabled={busy !== ""}>
              <legend className="text-sm font-semibold text-on-surface mb-2">{t("admin.dtf.kind")}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {(["ai", "pattern", "ready"] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={choice(kind === k)}>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-on-surface">
                      {k !== "ready" && <Sparkles className="h-4 w-4 shrink-0" />}
                      {t(KIND_TEXT[k][0])}
                    </span>
                    <span className="mt-1 block text-xs text-text-muted">{t(KIND_TEXT[k][1])}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            {kind === "pattern" && <PieceSize piece={piece} onChange={setPiece} disabled={busy !== ""} />}

            {kind !== "ready" && (
              <>
                {info && !info.on && <p className="text-sm text-amber-700 dark:text-amber-400">{t("admin.dtf.errOff")}</p>}
                <fieldset disabled={busy !== ""}>
                  <legend className="text-sm font-semibold text-on-surface mb-2">{t("admin.dtf.quality")}</legend>
                  <div className="grid gap-2 grid-cols-2">
                    {(["fast", "best"] as const).map((q) => (
                      <button key={q} type="button" aria-pressed={quality === q} onClick={() => setQuality(q)} className={choice(quality === q)}>
                        <span className="block text-sm font-semibold text-on-surface">{t(q === "fast" ? "admin.dtf.fast" : "admin.dtf.best")}</span>
                        <span className="block text-xs text-text-muted">{leftText(q)}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="block">
                  <span className="text-sm font-semibold text-on-surface">{t("admin.dtf.notes")}</span>
                  <input className={`${field} mt-1.5`} value={notes} maxLength={300} disabled={busy !== ""} onChange={(e) => setNotes(e.target.value)} placeholder={t("admin.dtf.notesHint")} />
                </label>
              </>
            )}

            <button type="button" className={`${btnPrimary} w-full h-11`} disabled={busy !== "" || (kind !== "ready" && info?.on === false) || (kind === "pattern" && !pieceCm)} onClick={make}>
              {busy === "drawing" || busy === "cutting" ? <Loader2 className="h-4 w-4 animate-spin" /> : drawn ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              {busy === "drawing" ? t("admin.dtf.drawing") : busy === "cutting" ? t("admin.dtf.cutting") : drawn ? t("admin.dtf.again") : t("admin.dtf.make")}
            </button>
          </section>

          {/* ---------- the print file ---------- */}
          <section className={`${card} p-4 space-y-4`}>
            <h2 className="font-bold text-on-surface">{t("admin.dtf.result")}</h2>
            <div className="relative flex min-h-[220px] items-center justify-center overflow-hidden rounded-lg border border-border-light p-3" style={{ background: shirt || CHECKER }}>
              {pattern && pieceCm ? (
                <PatternResult src={pattern.url} piece={pieceCm} mirror={mirror} />
              ) : cut?.url ? (
                // eslint-disable-next-line @next/next/no-img-element -- made in this browser
                <img src={cut.url} alt={t("admin.dtf.result")} onClick={onTap} className={`block max-h-[46vh] max-w-full ${tapping ? "cursor-crosshair" : ""}`} />
              ) : (
                <p className="rounded-lg bg-surface-card/90 px-3 py-2 text-sm text-text-muted">{cut ? t("admin.dtf.nothingLeft") : t("admin.dtf.empty")}</p>
              )}
              {busy !== "" && (
                <div className="absolute inset-0 flex items-center justify-center bg-surface-card/60" role="status">
                  <span className="inline-flex items-center gap-2 rounded-lg bg-surface-card px-3 py-2 text-sm font-semibold text-on-surface shadow">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t(busy === "drawing" ? "admin.dtf.drawing" : busy === "making" ? "admin.dtf.making" : "admin.dtf.cutting")}
                  </span>
                </div>
              )}
            </div>

            {pattern && (
              <>
                <label className="flex items-center gap-2 text-sm text-on-surface">
                  <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} className="h-4 w-4" />
                  {t("admin.dtf.mirror")}
                </label>
                <div className="space-y-1.5 text-sm">
                  <p className="font-semibold text-on-surface">{t("admin.dtf.check")}</p>
                  <Line tone="warn">{t("admin.dtf.checkPattern")}</Line>
                  <Line tone="info">{t("admin.dtf.patternSharp")}</Line>
                  <Line tone="info">{t("admin.dtf.patternPieces")}</Line>
                  <Line tone="info">{t("admin.dtf.rights")}</Line>
                </div>
                <button type="button" className={`${btnPrimary} w-full h-11`} disabled={!pieceCm || busy !== ""} onClick={download}>
                  {busy === "making" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {busy === "making" ? t("admin.dtf.making") : t("admin.dtf.download")}
                </button>
              </>
            )}

            {cut && (
              <>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("admin.dtf.on")}>
                  <span className="text-xs text-text-muted">{t("admin.dtf.on")}</span>
                  {["", ...SHIRTS].map((c) => (
                    <button
                      key={c || "none"}
                      type="button"
                      aria-label={c || "PNG"}
                      aria-pressed={shirt === c}
                      onClick={() => setShirt(c)}
                      className={`h-8 w-8 rounded-full border border-border-light ${shirt === c ? "ring-2 ring-accent-gold ring-offset-2 ring-offset-surface-card" : ""}`}
                      style={{ background: c || CHECKER }}
                    />
                  ))}
                </div>

                <div className="space-y-3 rounded-lg bg-surface-subtle p-3">
                  <label className="block text-sm">
                    <span className="font-semibold text-on-surface">{t("admin.dtf.strength")}</span>
                    <input
                      type="range"
                      min={10}
                      max={150}
                      value={options.tolerance}
                      onChange={(e) => recut({ ...options, tolerance: Number(e.target.value) }, 300)}
                      className="mt-1 w-full accent-[rgb(var(--c-accent-gold))]"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-on-surface">
                    <input type="checkbox" checked={options.everywhere} onChange={(e) => recut({ ...options, everywhere: e.target.checked })} className="h-4 w-4" />
                    {t("admin.dtf.inside")}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" aria-pressed={tapping} onClick={() => setTapping(!tapping)} className={`${btnGhost} ${tapping ? "!border-accent-gold !bg-accent-gold/10" : ""}`}>
                      <Eraser className="h-4 w-4" />
                      {t("admin.dtf.tap")}
                    </button>
                    {options.taps.length > 0 && (
                      <button type="button" className={btnGhost} disabled={busy !== ""} onClick={() => recut({ ...options, taps: options.taps.slice(0, -1) })}>
                        <Undo2 className="h-4 w-4" />
                        {t("admin.dtf.undo")}
                      </button>
                    )}
                    {tapping && <span className="text-xs text-text-muted">{t("admin.dtf.tapHint")}</span>}
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="dtf-width" className="text-sm font-semibold text-on-surface">{t("admin.dtf.size")}</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <input
                        id="dtf-width"
                        type="number"
                        inputMode="decimal"
                        min={1}
                        max={FILM_WIDTH_CM}
                        step={0.5}
                        value={width}
                        onChange={(e) => setWidth(e.target.value)}
                        className={`${field} !w-24 tabular-nums`}
                      />
                      <span className="text-sm text-text-muted">{t("admin.dtf.cm")}</span>
                    </span>
                    {SIZES.map((s) => (
                      <button key={s.id} type="button" aria-pressed={cm === s.cm} onClick={() => setWidth(String(s.cm))} className={`${btnGhost} ${cm === s.cm ? "!border-accent-gold !bg-accent-gold/10" : ""}`}>
                        {t(`admin.dtf.${s.id}`)} · {num(s.cm)}
                      </button>
                    ))}
                  </div>
                  {size && !tooBig && (
                    <p className="text-xs text-text-muted tabular-nums">
                      {t("admin.dtf.sizeLine", { w: num(cm, 1), h: num(size.heightCm, 1), pw: num(size.width), ph: num(size.height) })}
                    </p>
                  )}
                  {tooBig && <p className="text-sm text-red-600 dark:text-red-400">{t("admin.dtf.tooBig")}</p>}
                </div>

                {cut.bounds && (
                  <div className="space-y-1.5 text-sm">
                    <p className="font-semibold text-on-surface">{t("admin.dtf.check")}</p>
                    {cut.kind === "ai" && <Line tone="warn">{t("admin.dtf.checkAi")}</Line>}
                    {warnings.map((w) => (
                      <Line key={w} tone="warn">{w}</Line>
                    ))}
                    {warnings.length === 0 && <Line tone="good">{t("admin.dtf.good")}</Line>}
                    <Line tone="info">{t("admin.dtf.white")}</Line>
                    <Line tone="info">{t("admin.dtf.rights")}</Line>
                  </div>
                )}

                <button type="button" className={`${btnPrimary} w-full h-11`} disabled={!size || tooBig || busy !== ""} onClick={download}>
                  {busy === "making" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {busy === "making" ? t("admin.dtf.making") : t("admin.dtf.download")}
                </button>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
