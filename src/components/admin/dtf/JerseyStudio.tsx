"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Download, ImagePlus, Loader2, Plus, ScanSearch, Sparkles, Square } from "lucide-react";
import { useT } from "@/i18n/client";
import { btnGhost, btnPrimary, card, field } from "@/components/admin/pos/api";
import { usePasteDrop } from "@/components/custom-jersey/usePasteDrop";
import { DtfWorker, readPixels, type CropArea } from "@/lib/dtf/client";
import { creditCost } from "@/lib/ai/credits";
import { PIECES, type ElementType, type PieceId } from "@/lib/dtf/jersey";
import { drawPiece, flipPiece, readJerseyPhoto, type DrawnPiece } from "@/lib/dtf/jersey-client";
import { PATTERN_DPI, cmToPx } from "@/lib/dtf/pixels";
import { drawError, stopsAll, type AiChoice } from "./ai-choice";
import { ElementList } from "./ElementList";
import { Line } from "./Line";
import { ModelPicker } from "./ModelPicker";
import { PhotoBoxes, type PhotoBox } from "./PhotoBoxes";
import { PieceCard } from "./PieceCard";
import { START_SIZES, loadSizes, pieceCm, saveSizes, sizeKey, type Sizes } from "./piece-size";

/**
 * A whole jersey from one or two photos: the free AI finds the front, back,
 * sleeves and logos, then each piece is drawn flat for sublimation (150 DPI).
 * Pieces after the first are shown the first one, so the set goes together.
 * A piece that is not in the photo is made up to match. Logos open in the other
 * tab as their own transparent PNG. Nothing is uploaded or kept.
 */

export interface Version extends DrawnPiece {
  from: "photo" | "match" | "flip";
  rawUrl: string;
  matchedUrl: string;
}
interface Piece {
  on: boolean;
  /** Where it is in which photo; null = make it up. */
  spot: { photo: number; area: CropArea } | null;
  versions: Version[];
  at: number;
  error: string;
}
export interface Mark {
  id: number;
  photo: number;
  area: CropArea;
  /** "hole" = neck opening or label: only painted over. */
  type: ElementType | "hole";
  label: string;
}
type Pieces = Record<PieceId, Piece>;

const MAX_PHOTOS = 2;
const fresh = (): Pieces => Object.fromEntries(PIECES.map((id) => [id, { on: true, spot: null, versions: [], at: 0, error: "" }])) as unknown as Pieces;
const otherSleeve = (id: PieceId): PieceId | null => (id === "left_sleeve" ? "right_sleeve" : id === "right_sleeve" ? "left_sleeve" : null);
const PIECE_TEXT = {
  front: "admin.dtf.jersey.front",
  back: "admin.dtf.jersey.back",
  left_sleeve: "admin.dtf.jersey.leftSleeve",
  right_sleeve: "admin.dtf.jersey.rightSleeve",
} as const;

export default function JerseyStudio({ ai, active, onPrint }: {
  ai: AiChoice;
  /** This tab is showing: only then does it take pasted pictures. */
  active: boolean;
  /** Opens a logo or text in the single-print tab. */
  onPrint: (file: File, area: CropArea, notes: string) => void;
}) {
  const { t, locale } = useT();
  const input = useRef<HTMLInputElement>(null);
  const adding = useRef(false);
  const worker = useRef<DtfWorker | null>(null);
  /** Goes up when the photos change; an answer for older photos is dropped. */
  const job = useRef(0);
  const stop = useRef(false);
  const nextMark = useRef(1);
  const urls = useRef<string[]>([]);

  const [photos, setPhotos] = useState<{ file: File; url: string; read: boolean }[]>([]);
  const [shown, setShown] = useState(0);
  const [pieces, setPieces] = useState<Pieces>(fresh);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [chosen, setChosen] = useState("");
  const [sizes, setSizes] = useState<Sizes>(START_SIZES);
  const [logos, setLogos] = useState(false);
  const [colours, setColours] = useState(true);
  const [mirror, setMirror] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"" | "reading" | "saving" | PieceId>("");
  const [error, setError] = useState("");

  const num = useCallback((n: number, digits = 0) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US", { maximumFractionDigits: digits }).format(n), [locale]);

  useEffect(() => {
    const made = urls.current;
    return () => {
      worker.current?.close();
      worker.current = null;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);
  const urlFor = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    return url;
  };

  const patch = (id: PieceId, change: Partial<Piece>) => setPieces((all) => ({ ...all, [id]: { ...all[id], ...change } }));

  const take = (files: File[]) => {
    const add = adding.current && photos.length > 0;
    adding.current = false;
    const good = files.filter((f) => f.type.startsWith("image/")).slice(0, add ? MAX_PHOTOS - photos.length : MAX_PHOTOS);
    if (!good.length) {
      if (files.length) setError(t("admin.dtf.errFile"));
      return;
    }
    setError("");
    const next = good.map((file) => ({ file, url: urlFor(file), read: false }));
    if (add) {
      setPhotos([...photos, ...next]);
      setShown(photos.length);
      return;
    }
    job.current++;
    setPhotos(next);
    setShown(0);
    setPieces(fresh());
    setMarks([]);
    setChosen("");
    setSizes(loadSizes());
  };
  const { dragging, dropProps } = usePasteDrop(take, active && busy === "");
  const choosePhotos = (add: boolean) => {
    adding.current = add;
    input.current?.click();
  };

  // ---- find the pieces ----
  const read = async () => {
    const id = job.current;
    setBusy("reading");
    setError("");
    setChosen("");
    try {
      for (let n = 0; n < photos.length; n++) {
        if (photos[n].read) continue;
        const r = await readJerseyPhoto(photos[n].file);
        if (id !== job.current) return;
        setPhotos((all) => all.map((p, i) => (i === n ? { ...p, read: true } : p)));
        if (!r.garment) {
          setError(t("admin.dtf.jersey.notJersey"));
          continue;
        }
        setPieces((all) => {
          const next = { ...all };
          for (const p of r.pieces) if (!next[p.id].spot) next[p.id] = { ...next[p.id], spot: { photo: n, area: p.area } };
          return next;
        });
        const found: Mark[] = [
          ...r.elements.map((e) => ({ id: nextMark.current++, photo: n, area: e.area, type: e.type, label: e.label })),
          ...r.holes.map((area) => ({ id: nextMark.current++, photo: n, area, type: "hole" as const, label: "" })),
        ];
        setMarks((all) => [...all, ...found]);
      }
    } catch (err) {
      if (id === job.current) setError(t(drawError(err) === "admin.dtf.errRefused" ? "admin.dtf.jersey.notRead" : drawError(err)));
    } finally {
      ai.reload();
      setBusy("");
    }
  };

  // ---- draw them ----
  const cmOf = (id: PieceId) => pieceCm(sizes[sizeKey(id)], sizes.bleed);
  const make = async (wanted: PieceId[]) => {
    const model = ai.model;
    if (!model || busy) return;
    const id = job.current;
    stop.current = false;
    setError("");
    // Finished pieces the new ones must go with. A piece being drawn again does not count.
    const done: Partial<Record<PieceId, DrawnPiece>> = {};
    for (const p of PIECES) if (!wanted.includes(p) && pieces[p].versions.length) done[p] = pieces[p].versions[pieces[p].at];
    // What is in a photo first: the rest is made to match it.
    const order = [...wanted].sort((a, b) => Number(!pieces[a].spot) - Number(!pieces[b].spot) || PIECES.indexOf(a) - PIECES.indexOf(b));
    for (const p of order) {
      if (stop.current || id !== job.current) break;
      const { spot } = pieces[p];
      const cm = cmOf(p);
      if (!cm) continue;
      const style = done.front ?? done.back ?? null;
      const twin = otherSleeve(p);
      const pair = twin && !spot ? done[twin] : undefined;
      if (!spot && !style && !pair) {
        patch(p, { error: t("admin.dtf.jersey.needBox") });
        continue;
      }
      setBusy(p);
      patch(p, { error: "" });
      try {
        const drawn = pair
          ? await flipPiece(pair)
          : await drawPiece({
              photo: spot ? { file: photos[spot.photo].file, area: spot.area } : null,
              cover: spot ? marks.filter((m) => m.photo === spot.photo && (m.type === "hole" || !logos)).map((m) => m.area) : [],
              style,
              ratio: cm.fileWidth / cm.fileHeight,
              sleeve: twin !== null,
              logos,
              model: model.id,
              notes,
            });
        if (id !== job.current) break;
        done[p] = drawn;
        const version: Version = { ...drawn, from: pair ? "flip" : spot ? "photo" : "match", rawUrl: urlFor(drawn.raw), matchedUrl: urlFor(drawn.matched) };
        setPieces((all) => ({ ...all, [p]: { ...all[p], versions: [...all[p].versions, version], at: all[p].versions.length } }));
      } catch (err) {
        if (id !== job.current) break;
        patch(p, { error: t(drawError(err)) });
        if (stopsAll(err)) break;
      }
    }
    ai.reload();
    setBusy("");
  };

  // ---- files ----
  const save = async (ids: PieceId[]) => {
    if (busy) return;
    setBusy("saving");
    setError("");
    try {
      for (const p of ids) {
        const v = pieces[p].versions[pieces[p].at];
        const cm = cmOf(p);
        if (!v || !cm) continue;
        worker.current ??= new DtfWorker();
        const r = await worker.current.pattern(await readPixels(colours ? v.matched : v.raw), cm.fileWidth, cm.fileHeight, mirror);
        const url = URL.createObjectURL(r.file);
        const a = document.createElement("a");
        a.href = url;
        a.download = `jersey-${p.replace("_", "-")}-${cm.width}x${cm.height}cm-plus${sizes.bleed}-${PATTERN_DPI}dpi${mirror ? "-mirror" : ""}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch {
      setError(t("admin.dtf.errMake"));
    } finally {
      setBusy("");
    }
  };

  // ---- boxes on the photo ----
  const boxes: PhotoBox[] = [
    ...PIECES.flatMap((p) => {
      const s = pieces[p].spot;
      return s?.photo === shown ? [{ key: p, label: t(PIECE_TEXT[p]), area: s.area, tone: "piece" as const }] : [];
    }),
    ...marks
      .filter((m) => m.photo === shown)
      .map((m) => ({ key: `m${m.id}`, label: m.type === "hole" ? t("admin.dtf.jersey.hole") : m.label || t(`admin.dtf.jersey.${m.type}`), area: m.area, tone: m.type === "hole" ? ("hole" as const) : ("element" as const) })),
  ];
  const onDraw = (area: CropArea) => {
    const p = PIECES.find((k) => k === chosen);
    if (p) {
      patch(p, { spot: { photo: shown, area }, error: "" });
      return;
    }
    if (chosen === "new") {
      const id = nextMark.current++;
      setMarks([...marks, { id, photo: shown, area, type: "logo", label: "" }]);
      setChosen(`m${id}`);
      return;
    }
    setMarks(marks.map((m) => (`m${m.id}` === chosen ? { ...m, area, photo: shown } : m)));
  };
  const chosenMark = marks.find((m) => `m${m.id}` === chosen);
  const chosenText = PIECES.some((k) => k === chosen)
    ? t(PIECE_TEXT[chosen as PieceId])
    : chosen === "new"
      ? t("admin.dtf.jersey.newMark")
      : chosenMark
        ? chosenMark.type === "hole" ? t("admin.dtf.jersey.hole") : chosenMark.label || t(`admin.dtf.jersey.${chosenMark.type}`)
        : "";

  const size = (key: keyof Sizes, side: "width" | "height", text: string) => {
    if (key === "bleed") return;
    const next = { ...sizes, [key]: { ...sizes[key], [side]: text } };
    setSizes(next);
    saveSizes(next);
  };

  const ticked = PIECES.filter((p) => pieces[p].on);
  const ready = PIECES.filter((p) => pieces[p].on && pieces[p].versions.length > 0);
  const sizesOk = ticked.every((p) => cmOf(p));
  const unread = photos.some((p) => !p.read);
  const drawing = PIECES.some((p) => p === busy);
  // A sleeve that is in no photo is turned around from the other one, without the AI.
  const turned = (["left_sleeve", "right_sleeve"] as const).some((p) => !pieces[p].spot && ticked.includes(p)) && ticked.includes("left_sleeve") && ticked.includes("right_sleeve") ? 1 : 0;
  const pictures = ticked.length - turned;
  const unreadCount = photos.filter((p) => !p.read).length;
  const price = !ai.model || pictures < 1
    ? ""
    : ai.model.usd > 0
      ? t("admin.dtf.ai.costUsd", { usd: num(ai.model.usd * pictures, 2) })
      : t("admin.dtf.ai.cost", { n: num(creditCost(ai.model.neurons * pictures)) });

  return (
    <div className="space-y-4" {...dropProps}>
      <p className="text-sm text-text-muted max-w-3xl">{t("admin.dtf.jersey.intro")}</p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          take(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          {error}
        </p>
      )}

      {photos.length === 0 ? (
        <button
          type="button"
          onClick={() => choosePhotos(false)}
          className={`w-full rounded-xl border-2 border-dashed px-4 py-16 text-center transition-colors ${dragging ? "border-accent-gold bg-accent-gold/10" : "border-border-light bg-surface-card hover:bg-surface-subtle"}`}
        >
          <ImagePlus className="mx-auto h-10 w-10 text-text-muted" />
          <span className="mt-3 block font-semibold text-on-surface">{t("admin.dtf.jersey.upload")}</span>
          <span className="mt-1 block text-sm text-text-muted">{t("admin.dtf.jersey.uploadHint")}</span>
        </button>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 items-start">
          {/* ---------- the photo ---------- */}
          <section className={`${card} p-4 space-y-4 ${dragging ? "ring-2 ring-accent-gold" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto font-bold text-on-surface">{t("admin.dtf.jersey.photo")}</h2>
              {photos.length < MAX_PHOTOS && (
                <button type="button" className={btnGhost} disabled={busy !== ""} onClick={() => choosePhotos(true)}>
                  <Plus className="h-4 w-4" />
                  {t("admin.dtf.jersey.addBack")}
                </button>
              )}
              <button type="button" className={btnGhost} disabled={busy !== ""} onClick={() => choosePhotos(false)}>
                <ImagePlus className="h-4 w-4" />
                {t("admin.dtf.jersey.another")}
              </button>
            </div>
            {photos.length > 1 && (
              <div className="flex gap-2" role="group" aria-label={t("admin.dtf.jersey.photo")}>
                {photos.map((p, i) => (
                  <button key={p.url} type="button" aria-pressed={shown === i} onClick={() => setShown(i)} className={`${btnGhost} ${shown === i ? "!border-accent-gold !bg-accent-gold/10" : ""}`}>
                    {t("admin.dtf.jersey.photoN", { n: num(i + 1) })}
                  </button>
                ))}
              </div>
            )}
            <PhotoBoxes src={photos[shown].url} alt={t("admin.dtf.jersey.photo")} boxes={boxes} chosen={chosen} onChoose={setChosen} onDraw={onDraw} disabled={busy !== ""} />
            <p className="text-xs text-text-muted">{chosenText ? t("admin.dtf.jersey.drawBox", { name: chosenText }) : t("admin.dtf.jersey.boxHint")}</p>

            {unread && (
              <button type="button" className={`${btnPrimary} w-full h-11`} disabled={busy !== "" || !ai.info || ai.info.readsLeft < 1} onClick={() => void read()}>
                {busy === "reading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanSearch className="h-4 w-4" />}
                {t(busy === "reading" ? "admin.dtf.jersey.reading" : "admin.dtf.jersey.read")}
              </button>
            )}
            {unread && ai.info && ai.info.readsLeft >= 1 && <p className="text-xs text-text-muted">{t("admin.dtf.ai.cost", { n: num(creditCost(ai.info.readNeurons * unreadCount)) })}</p>}
            {unread && ai.info && ai.info.readsLeft < 1 && <p className="text-xs text-text-muted">{t("admin.dtf.jersey.readNone")}</p>}

            <ElementList
              marks={marks.filter((m) => m.type !== "hole")}
              chosen={chosen}
              disabled={busy !== ""}
              onChoose={(m) => {
                setShown(m.photo);
                setChosen(chosen === `m${m.id}` ? "" : `m${m.id}`);
              }}
              onRemove={(m) => {
                setMarks(marks.filter((x) => x.id !== m.id));
                setChosen("");
              }}
              adding={chosen === "new"}
              onAdd={() => setChosen(chosen === "new" ? "" : "new")}
              onPrint={(m) => {
                const pad = 0.12;
                const x = Math.max(0, m.area.x - m.area.width * pad);
                const y = Math.max(0, m.area.y - m.area.height * pad);
                const area = { x, y, width: Math.min(1 - x, m.area.width * (1 + pad * 2)), height: Math.min(1 - y, m.area.height * (1 + pad * 2)) };
                const words = (m.type === "text" || m.type === "number") && m.label ? `the text says ${m.label.replace(/["“”]/g, "")}` : "";
                onPrint(photos[m.photo].file, area, words);
              }}
            />

            <ModelPicker ai={ai} disabled={busy !== ""} />
            <label className="block">
              <span className="text-sm font-semibold text-on-surface">{t("admin.dtf.notes")}</span>
              <input className={`${field} mt-1.5`} value={notes} maxLength={300} disabled={busy !== ""} onChange={(e) => setNotes(e.target.value)} placeholder={t("admin.dtf.jersey.notesHint")} />
            </label>
          </section>

          {/* ---------- the pieces ---------- */}
          <section className={`${card} p-4 space-y-4`}>
            <h2 className="font-bold text-on-surface">{t("admin.dtf.jersey.pieces")}</h2>
            <div className="space-y-2 text-sm text-on-surface">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={logos} disabled={busy !== ""} onChange={(e) => setLogos(e.target.checked)} className="h-4 w-4" />
                {t("admin.dtf.jersey.keepLogos")}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={colours} onChange={(e) => setColours(e.target.checked)} className="h-4 w-4" />
                {t("admin.dtf.jersey.matchColours")}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} className="h-4 w-4" />
                {t("admin.dtf.mirror")}
              </label>
              <label className="flex items-center gap-2">
                {t("admin.dtf.jersey.bleed")}
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={5}
                  step={0.5}
                  value={sizes.bleed}
                  disabled={busy !== ""}
                  onChange={(e) => {
                    const next = { ...sizes, bleed: e.target.value };
                    setSizes(next);
                    saveSizes(next);
                  }}
                  className={`${field} !w-20 tabular-nums`}
                />
                {t("admin.dtf.cm")}
              </label>
            </div>

            <div className="space-y-3">
              {PIECES.map((p) => {
                const piece = pieces[p];
                const cm = cmOf(p);
                return (
                  <PieceCard
                    key={p}
                    name={t(PIECE_TEXT[p])}
                    on={piece.on}
                    onToggle={(on) => patch(p, { on })}
                    source={piece.spot ? "photo" : "match"}
                    choosing={chosen === p}
                    onBox={() => {
                      if (piece.spot) setShown(piece.spot.photo);
                      setChosen(chosen === p ? "" : p);
                    }}
                    onClearBox={() => {
                      patch(p, { spot: null });
                      setChosen("");
                    }}
                    size={sizes[sizeKey(p)]}
                    onSize={(side, text) => size(sizeKey(p), side, text)}
                    sizeLine={cm ? t("admin.dtf.jersey.fileLine", { w: num(cm.fileWidth, 1), h: num(cm.fileHeight, 1), pw: num(cmToPx(cm.fileWidth, PATTERN_DPI)), ph: num(cmToPx(cm.fileHeight, PATTERN_DPI)) }) : ""}
                    shape={cm ? cm.fileWidth / cm.fileHeight : 1}
                    versions={piece.versions}
                    at={piece.at}
                    onVersion={(at) => patch(p, { at })}
                    matched={colours}
                    mirror={mirror}
                    error={piece.error}
                    working={busy === p}
                    disabled={busy !== ""}
                    canDraw={ai.model !== undefined && cm !== null}
                    onDraw={() => void make([p])}
                    onSave={() => void save([p])}
                  />
                );
              })}
            </div>

            {drawing ? (
              <button type="button" className={`${btnGhost} w-full h-11`} onClick={() => (stop.current = true)}>
                <Square className="h-4 w-4" />
                {t("admin.dtf.jersey.stop")}
              </button>
            ) : (
              <button type="button" className={`${btnPrimary} w-full h-11`} disabled={busy !== "" || ticked.length === 0 || !sizesOk || !ai.model || !PIECES.some((p) => pieces[p].spot)} onClick={() => void make(ticked)}>
                <Sparkles className="h-4 w-4" />
                {t("admin.dtf.jersey.make", { n: num(ticked.length) })}
              </button>
            )}
            {!drawing && price && PIECES.some((p) => pieces[p].spot) && <p className="text-xs text-text-muted">{price}</p>}
            {!PIECES.some((p) => pieces[p].spot) && <p className="text-xs text-text-muted">{t("admin.dtf.jersey.first")}</p>}

            {ready.length > 0 && (
              <>
                <div className="space-y-1.5 text-sm">
                  <p className="font-semibold text-on-surface">{t("admin.dtf.check")}</p>
                  <Line tone="warn">{t("admin.dtf.checkPattern")}</Line>
                  <Line tone="info">{t("admin.dtf.jersey.sizesNote")}</Line>
                  <Line tone="info">{t("admin.dtf.patternSharp")}</Line>
                  <Line tone="info">{t("admin.dtf.rights")}</Line>
                </div>
                <button type="button" className={`${btnPrimary} w-full h-11`} disabled={busy !== "" || !sizesOk} onClick={() => void save(ready)}>
                  {busy === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {busy === "saving" ? t("admin.dtf.making") : t("admin.dtf.jersey.saveAll", { n: num(ready.length) })}
                </button>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
