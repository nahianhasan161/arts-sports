"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Camera, ScanSearch } from "lucide-react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { thumbUrl } from "@/lib/media/thumb";
import { taka } from "@/lib/pos/types";
import { api, btnGhost, btnPrimary, card, dateTime, field } from "@/components/admin/pos/api";
import { CameraScan } from "@/components/admin/pos/CameraScan";
import type { TraceLot, TraceResult, TraceShelf, TraceUnit } from "@/lib/pos/trace-types";
import { PageBar } from "@/components/admin/shell/ControlPanel";
import { EmptyState } from "@/components/admin/shell/EmptyState";

/**
 * "Find a piece": scan any label (or type L12 / P34 / a barcode) and see
 * the item, its lot (which purchase, supplier, buying price, what is left
 * where) or its numbered piece (where it is, which bill sold it), with the
 * full history. Damaged / lost pieces are taken out from that exact lot or
 * piece. API: api/admin/stock/trace. The search term is kept in ?q=.
 */
export function Trace() {
  const { t } = useT();
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const base = pathname.startsWith("/admin/offline") ? "/admin/offline" : "/admin/online";
  const [q, setQ] = useState(params.get("q") ?? "");
  const [result, setResult] = useState<TraceResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const find = useCallback(
    async (term: string) => {
      const v = term.trim();
      if (!v) return;
      setBusy(true);
      setNotice(null);
      const res = await api<TraceResult>(`/api/admin/stock/trace?q=${encodeURIComponent(v)}`);
      setBusy(false);
      if (!res.ok) {
        setResult(null);
        return setError(/stock_lot|Lot tracking/i.test(res.error) ? t("shop.trace.notReady") : res.error === "Nothing found for that code" ? t("shop.trace.notFound") : res.error);
      }
      setError(null);
      setResult(res.data);
      // Opened from a link ("product:<id>" / "variant:<id>"): show the item's own code instead.
      const shown = /^(product|variant):/.test(v) ? res.data.item.code ?? v : v;
      if (shown !== v) setQ(shown);
      const url = new URL(window.location.href);
      url.searchParams.set("q", shown);
      router.replace(`${url.pathname}?${url.searchParams}`, { scroll: false });
    },
    [router, t]
  );

  // A link with ?q= opens straight on that code.
  const first = useRef(params.get("q"));
  useEffect(() => {
    if (first.current) void find(first.current);
    input.current?.focus();
  }, [find]);

  const go = (term: string) => {
    setQ(term);
    void find(term);
  };

  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageBar />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void find(q);
        }}
        className="flex gap-2"
      >
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("shop.trace.placeholder")} className={`${field} !text-base`} autoComplete="off" />
        <button type="button" className={btnGhost} onClick={() => setCamera(true)} aria-label={t("shop.scan.camera")} title={t("shop.scan.camera")}>
          <Camera className="w-4 h-4" />
        </button>
        <button className={btnPrimary} disabled={busy || !q.trim()}>
          {t("shop.trace.find")}
        </button>
      </form>
      {camera && (
        <CameraScan
          onCode={(code) => {
            setCamera(false);
            go(code);
          }}
          onClose={() => setCamera(false)}
        />
      )}

      {error && <p className="text-sm text-badge-discount">{error}</p>}
      {notice && <p className="text-sm text-emerald-600">{notice}</p>}

      {!result && !busy && !error && (
        <EmptyState
          icon={ScanSearch}
          title={t("shop.trace.emptyTitle")}
          text={t("shop.trace.hint")}
          action={
            <span className="flex flex-wrap justify-center gap-1.5 text-xs text-text-muted">
              {["L12", "P34", "AS10001234"].map((ex) => (
                <code key={ex} className="rounded border border-border-light bg-surface-subtle px-1.5 py-0.5 font-mono">{ex}</code>
              ))}
            </span>
          }
        />
      )}

      {result && (
        <>
          <ItemCard result={result} onChanged={(msg) => { setNotice(msg); void find(q); }} />
          {result.unit && <UnitCard unit={result.unit} />}
          {result.lot && <LotCard lot={result.lot} base={base} canSeeCost={result.can_see_cost} />}
          {result.kind === "item" && <LotsTable lots={result.lots} canSeeCost={result.can_see_cost} onOpen={(no) => go(`L${no}`)} />}
          {result.kind === "item" && result.units.length > 0 && (
            <section className={`${card} p-4`}>
              <h2 className="font-semibold text-on-surface mb-2">{t("shop.trace.pieces")} ({result.units.length})</h2>
              <div className="flex flex-wrap gap-1.5">
                {result.units.map((u) => (
                  <button key={u.id} onClick={() => go(`P${u.unit_no}`)} className="px-2 py-1 rounded border border-border-light text-xs tabular-nums hover:bg-surface-subtle" title={u.showroom ?? ""}>
                    #{u.unit_no}
                  </button>
                ))}
              </div>
            </section>
          )}
          {(result.unit || result.lot) && <WriteOff result={result} onDone={(msg) => { setNotice(msg); void find(q); }} />}
          <History result={result} onOpen={go} />
        </>
      )}
    </div>
  );
}

function ItemCard({ result, onChanged }: { result: TraceResult; onChanged: (message: string) => void }) {
  const { t } = useT();
  const { item } = result;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = async (on: boolean) => {
    setBusy(true);
    const res = await api<{ made: number }>(`/api/admin/products/${item.product_id}/track-units`, { on });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setError(null);
    onChanged(on ? t("shop.trace.trackMade", { n: res.data.made }) : t("shop.trace.trackOff"));
  };
  return (
    <section className={`${card} p-4 flex gap-4 items-start`}>
      {item.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbUrl(item.image)} alt="" className="w-20 h-20 rounded object-cover bg-surface-subtle flex-shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-on-surface">
          {item.title} {item.label && <span className="text-text-muted font-normal">· {item.label}</span>}
        </p>
        <p className="text-xs text-text-muted mt-0.5">
          <code>{item.code ?? "—"}</code>
          {result.kind !== "item" && (
            <span className="ml-2 rounded bg-primary/10 text-primary px-1.5 py-0.5 font-semibold">
              {result.kind === "lot" ? `${t("shop.trace.lotView")} L${result.lot?.lot_no}` : `${t("shop.trace.pieceView")} #${result.unit?.unit_no}`}
            </span>
          )}
        </p>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={item.track_units} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
          <span>
            <span className="text-on-surface">{t("shop.trace.trackOn")}</span>
            <span className="block text-xs text-text-muted">{t("shop.trace.trackHint")}</span>
          </span>
        </label>
        {error && <p className="text-xs text-badge-discount mt-1">{error}</p>}
      </div>
    </section>
  );
}

function UnitCard({ unit }: { unit: TraceUnit }) {
  const { t } = useT();
  const tone = unit.status === "in_stock" ? "bg-emerald-600" : unit.status === "sold" ? "bg-primary" : "bg-badge-discount";
  return (
    <section className={`${card} p-4`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className={`rounded-md text-white text-sm font-semibold px-2.5 py-1 ${tone}`}>
          {t(`shop.trace.status_${unit.status}` as MessageKey, { shop: unit.showroom ?? "" })}
        </span>
        <span className="text-2xl font-bold tabular-nums text-on-surface">#{unit.unit_no}</span>
      </div>
      {unit.sale && (
        <div className="mt-3 text-sm grid gap-1">
          <Link href={`/admin/offline/pos/receipt/${unit.sale.id}`} className="text-primary underline">
            {t("shop.trace.soldTo", { receipt: unit.sale.receipt_no, date: dateTime(unit.sale.at) })}
          </Link>
          {unit.sale.price != null && <span>{t("shop.trace.soldPrice", { price: taka(unit.sale.price) })}</span>}
          {(unit.sale.customer || unit.sale.phone) && (
            <span className="text-text-muted">
              {t("shop.trace.customer")}: {[unit.sale.customer, unit.sale.phone].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function shelves(left: TraceShelf[]) {
  return left.map((s) => `${s.name} ${s.quantity}`).join(", ");
}

function LotCard({ lot, base, canSeeCost }: { lot: TraceLot; base: string; canSeeCost: boolean }) {
  const { t } = useT();
  const left = lot.left.reduce((s, x) => s + x.quantity, 0);
  return (
    <section className={`${card} p-4`}>
      <h2 className="font-semibold text-on-surface">
        {t("shop.trace.lotView")} L{lot.lot_no} ·{" "}
        {lot.kind === "opening" ? (
          t("shop.trace.opening")
        ) : (
          <>
            {t("shop.trace.purchase", { supplier: lot.supplier ?? t("shop.trace.noSupplier") })}
            {lot.supplier_id && (
              <Link href={`${base}/suppliers/${lot.supplier_id}`} className="ml-2 text-sm text-primary underline font-normal">
                {lot.receipt_no != null ? t("shop.trace.purchaseNo", { no: lot.receipt_no }) : lot.supplier}
              </Link>
            )}
          </>
        )}
      </h2>
      <p className="text-xs text-text-muted mt-0.5">{dateTime(lot.received_at)}</p>
      <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
        {canSeeCost && (
          <>
            <Stat label={t("shop.trace.billPrice")} value={lot.unit_cost != null ? taka(lot.unit_cost) : "—"} />
            <Stat label={t("shop.trace.realCost")} value={lot.cost != null ? taka(lot.cost) : "—"} hint={t("shop.trace.realCostHint")} strong />
          </>
        )}
        <Stat label={t("shop.trace.qtyIn")} value={String(lot.qty_in)} />
        <Stat label={t("shop.trace.inStock")} value={String(left)} hint={shelves(lot.left)} strong />
        <Stat label={t("shop.trace.sold")} value={String(lot.sold)} />
        <Stat label={t("shop.trace.returned")} value={String(lot.returned)} />
        <Stat label={t("shop.trace.writtenOff")} value={String(lot.written_off)} />
      </dl>
    </section>
  );
}

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className={`tabular-nums ${strong ? "text-lg font-bold text-on-surface" : "text-on-surface"}`}>{value}</dd>
      {hint && <dd className="text-[11px] text-text-muted">{hint}</dd>}
    </div>
  );
}

function LotsTable({ lots, canSeeCost, onOpen }: { lots: TraceLot[]; canSeeCost: boolean; onOpen: (lotNo: number) => void }) {
  const { t } = useT();
  if (!lots.length) return null;
  return (
    <section className={`${card} p-4 overflow-x-auto`}>
      <h2 className="font-semibold text-on-surface">{t("shop.trace.lots")}</h2>
      <p className="text-xs text-text-muted mb-2">{t("shop.trace.lotsHint")}</p>
      <table className="w-full text-sm">
        <thead className="text-xs text-text-muted text-left">
          <tr>
            <th className="py-1 pr-3">{t("shop.trace.lotView")}</th>
            <th className="py-1 pr-3" />
            {canSeeCost && <th className="py-1 pr-3 text-right">{t("shop.trace.realCost")}</th>}
            <th className="py-1 pr-3 text-right">{t("shop.trace.qtyIn")}</th>
            <th className="py-1 pr-3 text-right">{t("shop.trace.sold")}</th>
            <th className="py-1 text-right">{t("shop.trace.inStock")}</th>
          </tr>
        </thead>
        <tbody>
          {lots.map((l) => {
            const left = l.left.reduce((s, x) => s + x.quantity, 0);
            return (
              <tr key={l.id} className={`border-t border-border-light ${left ? "" : "text-text-muted"}`}>
                <td className="py-1.5 pr-3">
                  <button className="text-primary underline tabular-nums" onClick={() => onOpen(l.lot_no)}>
                    L{l.lot_no}
                  </button>
                </td>
                <td className="py-1.5 pr-3">
                  {l.kind === "opening" ? t("shop.trace.opening") : `${l.supplier ?? t("shop.trace.noSupplier")} · ${new Date(l.received_at).toLocaleDateString("en-GB")}`}
                </td>
                {canSeeCost && <td className="py-1.5 pr-3 text-right tabular-nums">{l.cost != null ? taka(l.cost) : "—"}</td>}
                <td className="py-1.5 pr-3 text-right tabular-nums">{l.qty_in}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{l.sold}</td>
                <td className="py-1.5 text-right tabular-nums font-semibold" title={shelves(l.left)}>
                  {left}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function WriteOff({ result, onDone }: { result: TraceResult; onDone: (message: string) => void }) {
  const { t } = useT();
  const shops: TraceShelf[] = result.unit
    ? result.unit.status === "in_stock" && result.unit.showroom_id
      ? [{ showroom_id: result.unit.showroom_id, name: result.unit.showroom ?? "", quantity: 1 }]
      : []
    : result.lot?.left ?? [];
  const [open, setOpen] = useState(false);
  const [shop, setShop] = useState(shops[0]?.showroom_id ?? "");
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState<"damaged" | "lost">("damaged");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!shops.length) return null;
  const max = shops.find((s) => s.showroom_id === shop)?.quantity ?? 1;

  const save = async () => {
    setBusy(true);
    const res = await api("/api/admin/stock/trace", {
      action: "writeoff",
      reason,
      showroom_id: shop,
      variant_id: result.item.variant_id,
      quantity: result.unit ? 1 : Math.min(max, Math.max(1, Number(qty) || 1)),
      lot_no: result.lot?.lot_no,
      unit_no: result.unit?.unit_no,
      note,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setError(null);
    setOpen(false);
    setNote("");
    onDone(t("shop.trace.saved"));
  };

  if (!open) {
    return (
      <button className={`${btnGhost} self-start`} onClick={() => setOpen(true)}>
        {t("shop.trace.writeOff")}
      </button>
    );
  }
  return (
    <section className={`${card} p-4 flex flex-col gap-3 max-w-xl`}>
      <h2 className="font-semibold text-on-surface">{t("shop.trace.writeOff")}</h2>
      <div className="flex gap-2">
        {(["damaged", "lost"] as const).map((r) => (
          <button key={r} type="button" onClick={() => setReason(r)} className={`${btnGhost} ${reason === r ? "!border-primary !text-primary" : ""}`}>
            {t(`shop.trace.${r}`)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-text-muted">
          {t("shop.trace.shop")}
          <select value={shop} onChange={(e) => setShop(e.target.value)} className={field}>
            {shops.map((s) => (
              <option key={s.showroom_id} value={s.showroom_id}>
                {s.name} ({s.quantity})
              </option>
            ))}
          </select>
        </label>
        {!result.unit && (
          <label className="text-xs text-text-muted">
            {t("shop.trace.howMany")}
            <input value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={field} />
          </label>
        )}
      </div>
      <label className="text-xs text-text-muted">
        {t("shop.trace.note")}
        <input value={note} onChange={(e) => setNote(e.target.value)} className={field} maxLength={300} />
      </label>
      {error && <p className="text-sm text-badge-discount">{error}</p>}
      <div className="flex gap-2">
        <button className={btnPrimary} disabled={busy || !note.trim()} onClick={() => void save()}>
          {t("shop.trace.save")}
        </button>
        <button className={btnGhost} onClick={() => setOpen(false)}>
          {t("shop.common.cancel")}
        </button>
      </div>
    </section>
  );
}

function History({ result, onOpen }: { result: TraceResult; onOpen: (term: string) => void }) {
  const { t } = useT();
  const reason = (r: string) => {
    const key = `shop.trace.reason_${r}` as MessageKey;
    const text = t(key);
    return text === key ? r : text;
  };
  return (
    <section className={`${card} p-4`}>
      <h2 className="font-semibold text-on-surface mb-2">{t("shop.trace.history")}</h2>
      {!result.moves.length ? (
        <p className="text-sm text-text-muted">{t("shop.trace.noHistory")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border-light text-sm">
          {result.moves.map((m, i) => (
            <li key={i} className="py-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-xs text-text-muted tabular-nums w-36 flex-shrink-0">{dateTime(m.at)}</span>
              <span className={`font-semibold tabular-nums w-10 text-right ${m.delta < 0 ? "text-badge-discount" : "text-emerald-600"}`}>
                {m.delta > 0 ? `+${m.delta}` : m.delta}
              </span>
              <span className="text-on-surface">{reason(m.reason)}</span>
              {m.showroom && <span className="text-text-muted">· {m.showroom}</span>}
              {result.kind !== "lot" && m.lot_no > 0 && (
                <button className="text-xs text-primary underline" onClick={() => onOpen(`L${m.lot_no}`)}>
                  L{m.lot_no}
                </button>
              )}
              {m.ref_label &&
                (m.ref_kind === "sale" && m.ref_id ? (
                  <Link href={`/admin/offline/pos/receipt/${m.ref_id}`} className="text-xs text-primary underline">
                    {m.ref_label}
                  </Link>
                ) : (
                  <span className="text-xs text-text-muted">{m.ref_label}</span>
                ))}
              {m.units.length > 0 && result.kind !== "unit" && (
                <span className="text-xs text-text-muted tabular-nums">
                  {m.units.slice(0, 12).map((n) => `#${n}`).join(" ")}
                  {m.units.length > 12 ? " …" : ""}
                </span>
              )}
              {m.staff && <span className="text-xs text-text-muted">· {m.staff}</span>}
              {m.note && m.ref_kind !== "sale" && <span className="text-xs text-text-muted basis-full pl-[12.25rem]">{m.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
