"use client";

import { useCallback, useEffect, useState } from "react";
import { OrderDesigns } from "@/components/custom-jersey/OrderDesigns";
import { AlertCircle, ArrowLeft, ArrowRight, Copy, Download, ImagePlus, Loader2, Pencil, X } from "lucide-react";
import { JerseyPreview } from "@/components/custom-jersey/JerseyPreview";
import { measureText, sizeLabel, sizeSummary } from "@/lib/custom-jersey/pricing";
import { canSendMockup, canSendPrice, CLOSED, SIZES, BOYS_SIZES, isBeforeApproval, isOverdue, MOCKUP_STAGE, staffMoves, logoTypeOf, type LogoType, type CustomOrderDetail, type CustomOrderStatus, type Pattern } from "@/lib/custom-jersey/types";
import { BOYS_CHART_SIZES } from "@/lib/custom-jersey/size-chart";
import { STATUS_LABEL, taka } from "./labels";
import { maxRedeemable, pointsValue, type LoyaltyRules } from "@/lib/loyalty";

const LOGO_LABEL: Record<LogoType, string> = { print: "printed", dtf: "DTF print", silicon: "silicon", embroidery: "embroidery" };

interface Payload {
  order: CustomOrderDetail;
  due: { total: number; paid: number; advance: number; payable: number; kind: "advance" | "balance" };
  customer_link: string;
  preview_url: string | null;
  logo_url: string | null;
  /** Loyalty points: rules and the customer's balance (off before 20261129120000). */
  loyalty?: LoyaltyRules;
  points_balance?: number;
}

const field = "px-2.5 py-1.5 text-sm bg-surface-subtle rounded border border-border-light";
const btn = "inline-flex items-center justify-center gap-1.5 text-xs font-bold uppercase px-3 py-2 rounded disabled:opacity-50";
const primary = `${btn} bg-primary text-primary-foreground`;
const outline = `${btn} border border-border-light bg-surface-card`;
const sectionTitle = "font-display uppercase font-bold text-primary text-xs tracking-wider mb-2";

async function uploadImage(file: File, kind: "mockup" | "gallery"): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", kind);
  const res = await fetch("/api/custom-jersey/upload", { method: "POST", body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Upload failed");
  return json.path as string;
}

export function OrderDrawer({
  orderId,
  staff,
  onClose,
  onChanged,
}: {
  orderId: string;
  staff: { id: string; name: string }[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [reason, setReason] = useState("");
  const [mockupPaths, setMockupPaths] = useState<{ path: string; preview: string }[]>([]);
  const [mockupNote, setMockupNote] = useState("");
  const [finalPrice, setFinalPrice] = useState("");
  const [reply, setReply] = useState("");
  const [pay, setPay] = useState({ amount: "", method: "cash", trx_id: "", note: "" });
  const [side, setSide] = useState<"front" | "back">("front");
  const [galleryCaption, setGalleryCaption] = useState("");
  const [editing, setEditing] = useState(false);

  const apply = useCallback((json: Payload) => {
    setData(json);
    setFinalPrice(String(json.order.final_price ?? json.order.estimated_price));
    setPay((p) => ({ ...p, amount: json.due.payable > 0 ? String(json.due.payable) : "" }));
  }, []);

  useEffect(() => {
    fetch(`/api/admin/custom-orders/${orderId}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Could not load the order");
        apply(json);
      })
      .catch((err) => setError(err.message));
  }, [orderId, apply]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const act = async (action: string, body: Record<string, unknown> = {}): Promise<boolean> => {
    setBusy(action + (body.to ?? ""));
    setError(null);
    try {
      const res = await fetch(`/api/admin/custom-orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...body }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.code === "due_left" && !body.allow_due) {
        if (confirm(`${json.error}. Mark it delivered anyway (for example, the courier collects it)?`)) return act(action, { ...body, allow_due: true });
        setError(json.error);
        return false;
      }
      if (!res.ok) {
        setError(json.error ?? "Could not save");
        return false;
      }
      apply(json);
      onChanged();
      return true;
    } catch {
      setError("Network problem. Try again.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const addMockupImages = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy("upload");
    setError(null);
    try {
      for (const file of Array.from(list).slice(0, 8 - mockupPaths.length)) {
        const path = await uploadImage(file, "mockup");
        setMockupPaths((prev) => [...prev, { path, preview: URL.createObjectURL(file) }]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(null);
    }
  };

  const addGalleryPhoto = async (file: File | undefined) => {
    if (!file) return;
    setBusy("gallery");
    setError(null);
    try {
      const path = await uploadImage(file, "gallery");
      if (await act("gallery_add", { image: path, caption: galleryCaption })) setGalleryCaption("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      setBusy(null);
    }
  };

  const designTitle = (id?: string | null) => data?.order.items.find((x) => x.id === id)?.title ?? "";
  const exportRoster = () => {
    if (!data) return;
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const num = (v?: number | null) => (v ? String(v) : "");
    const csv = [
      "Name,Number,Size,Sleeve,Fit,Chest,Length,Sleeve length,Pant,Design",
      ...data.order.roster.map((r) => [r.player_name, r.player_number, r.size, r.sleeve, r.fit ?? "men", num(r.chest), num(r.length), num(r.sleeve_length), r.pant_size ?? "", designTitle(r.item_id)].map(esc).join(",")),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.order.order_number}-team-list.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const o = data?.order;
  const moves = o ? staffMoves(o) : [];
  const next = moves.filter((s) => !["rejected", "changes_needed"].includes(s));
  const forward = next[0];
  const backward = next[1];
  const canPrice = o && canSendPrice(o);
  const canMockup = o && canSendMockup(o);
  /** Printing from the queue or the mockup stage = without the customer's own OK on their page. */
  const skipsOk = o && forward === "printing" && (o.status === "queued" || MOCKUP_STAGE.includes(o.status));
  const canDecline = moves.includes("rejected");
  const canAskChanges = moves.includes("changes_needed");
  const takesMoney = o && !isBeforeApproval(o) && !["rejected", "cancelled"].includes(o.status);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Custom order" className="w-full max-w-2xl h-full bg-surface overflow-y-auto shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-surface-card border-b border-border-light px-4 py-3 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-display font-bold text-primary text-lg leading-tight">{o?.order_number ?? "…"}</p>
            {o && (
              <p className="text-xs text-text-muted">
                {STATUS_LABEL[o.status]}
                {isOverdue(o) && <span className="ml-2 text-badge-discount font-bold">LATE</span>}
              </p>
            )}
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded hover:bg-surface-subtle">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="m-4 flex items-center gap-2 text-sm text-badge-discount bg-badge-discount/10 rounded-lg px-3 py-2" role="alert">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}
        {!o || !data ? (
          !error && (
            <div className="flex justify-center py-16 text-text-muted">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          )
        ) : (
          <div className="p-4 flex flex-col gap-5">
            {/* Customer */}
            <section className="bg-surface-card rounded-xl border border-border-light p-4">
              <div className="flex items-center justify-between">
                <h3 className={`${sectionTitle} mb-0`}>Customer</h3>
                {!CLOSED.includes(o.status) && !editing && (
                  <button className={outline} onClick={() => setEditing(true)}><Pencil className="w-3.5 h-3.5" /> Edit order</button>
                )}
              </div>
              {editing && (
                <EditDetails
                  order={o}
                  busy={busy !== null}
                  onCancel={() => setEditing(false)}
                  onSave={async (body) => { if (await act("edit", body)) setEditing(false); }}
                />
              )}
              <p className="text-sm font-semibold mt-2">{o.customer_name}</p>
              <p className="text-sm">
                <a href={`tel:${o.customer_phone}`} className="underline underline-offset-2 tabular-nums">{o.customer_phone}</a>
                {" · "}
                <a href={`https://wa.me/88${o.customer_phone}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">WhatsApp</a>
                {o.customer_email && <> · {o.customer_email}</>}
              </p>
              <p className="text-xs text-text-muted mt-1">
                {o.delivery_method === "pickup" ? "Collects from the shop" : `Delivery (${o.delivery_zone === "dhaka" ? "inside Dhaka" : "outside Dhaka"}): ${o.delivery_address}`}
              </p>
              <button
                className={`${outline} mt-2`}
                onClick={() => {
                  void navigator.clipboard?.writeText(data.customer_link);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? "Copied" : "Copy the customer's link"}
              </button>
            </section>

            {/* Next step */}
            <section className="bg-surface-card rounded-xl border border-border-light p-4 flex flex-col gap-3">
              <h3 className={sectionTitle}>Next step</h3>
              {o.status_reason && <p className="text-sm bg-surface-subtle rounded p-2">Reason given: {o.status_reason}</p>}
              {o.status === "approved" && <p className="text-sm">The customer confirmed the price. Waiting for the advance of <strong>{taka(o.advance_amount ?? 0)}</strong>; it moves to the queue by itself once that is paid. (Change the advance under Payments; No advance starts it now.)</p>}
              {o.status === "changes_needed" && <p className="text-sm">Waiting for the customer to send it again.</p>}
              {o.status === "price_sent" && <p className="text-sm">Waiting for the customer to confirm the price of <strong>{taka(data.due.total)}</strong> on their link. Then they pay the advance and the order joins the queue.</p>}
              {o.status === "queued" && <p className="text-sm">Make the mockup and send it. Printing starts when the customer says the design is right.</p>}
              {o.status === "mockup_sent" && <p className="text-sm">{isBeforeApproval(o) ? "Waiting for the customer to confirm the design and the price (an order from before the price came first)." : "Waiting for the customer to say the design is right. It moves to Printing by itself then."}</p>}
              {o.status === "revision_requested" && <p className="text-sm">The customer asked for a change (see Messages). Send a new mockup.</p>}

              {(forward || backward) && (
                <div className="flex flex-wrap gap-2">
                  {backward && (
                    <button className={outline} disabled={busy !== null} onClick={() => act("move", { to: backward })}>
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to {STATUS_LABEL[backward]}
                    </button>
                  )}
                  {forward && (
                    <button className={skipsOk ? outline : primary} disabled={busy !== null} onClick={() => (!skipsOk || confirm("Has the customer already said the design is right? Printing starts without waiting for them on their link.")) && act("move", { to: forward })}>
                      {busy === `move${forward}` && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {forward === "in_review" ? "Start review" : skipsOk ? "Design already OK: to Printing" : `Move to ${STATUS_LABEL[forward]}`} <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
              {forward === "delivered" && data.due.total - data.due.paid > 0 && (
                <p className="text-xs text-amber-700">Still to collect: {taka(data.due.total - data.due.paid)}. Record it under Payments when the money arrives.</p>
              )}

              {canPrice && (
                <div className="border-t border-border-light pt-3 flex flex-col gap-2">
                  <p className="text-sm font-semibold">{o.status === "price_sent" ? "Send a different price" : "Send the final price"}</p>
                  <label className="text-xs font-semibold flex flex-wrap items-center gap-2">
                    Final price ৳
                    <input type="number" min={0} className={`${field} w-32`} value={finalPrice} onChange={(e) => setFinalPrice(e.target.value)} />
                    <span className="font-normal text-text-muted">estimate was {taka(o.estimated_price)}; delivery {taka(o.delivery_charge)} is added on top</span>
                  </label>
                  <p className="text-xs text-text-muted">The price cannot be changed after the customer confirms it. The mockup comes after the advance.</p>
                  <button className={`${primary} self-start`} disabled={busy !== null || !(Number(finalPrice) > 0)} onClick={() => act("send_price", { final_price: Number(finalPrice) })}>
                    {busy === "send_price" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Send price to the customer
                  </button>
                </div>
              )}

              {canMockup && (
                <div className="border-t border-border-light pt-3 flex flex-col gap-2">
                  <p className="text-sm font-semibold">{o.mockups.length ? "Send a new mockup" : "Send the mockup"}</p>
                  <div className="flex flex-wrap gap-2">
                    {mockupPaths.map((m) => (
                      <div key={m.path} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={m.preview} alt="" className="w-20 h-20 object-cover rounded border border-border-light" />
                        <button aria-label="Remove" className="absolute -top-1.5 -right-1.5 bg-surface-card border border-border-light rounded-full p-0.5" onClick={() => setMockupPaths(mockupPaths.filter((x) => x.path !== m.path))}>
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    <label className="w-20 h-20 rounded border-2 border-dashed border-border-light flex items-center justify-center cursor-pointer text-text-muted hover:bg-surface-subtle">
                      {busy === "upload" ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
                      <input type="file" multiple accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { void addMockupImages(e.target.files); e.target.value = ""; }} />
                    </label>
                  </div>
                  <textarea className={`${field} w-full`} rows={2} placeholder="Note for the customer (optional)" value={mockupNote} onChange={(e) => setMockupNote(e.target.value)} />
                  <button
                    className={`${primary} self-start`}
                    disabled={busy !== null || mockupPaths.length === 0}
                    onClick={async () => {
                      if (await act("send_mockup", { images: mockupPaths.map((m) => m.path), note: mockupNote })) {
                        setMockupPaths([]);
                        setMockupNote("");
                      }
                    }}
                  >
                    {busy === "send_mockup" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Send mockup to the customer
                  </button>
                  {o.revision_count > 0 && <p className="text-xs text-text-muted">The customer has asked for {o.revision_count} change(s) so far.</p>}
                </div>
              )}

              {(canAskChanges || canDecline) && (
                <div className="border-t border-border-light pt-3 flex flex-col gap-2">
                  <textarea className={`${field} w-full`} rows={2} placeholder="Reason (the customer reads this): unclear picture, copyright logo, cannot be printed…" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    {canAskChanges && (
                      <button className={outline} disabled={busy !== null || reason.trim().length < 3} onClick={async () => (await act("move", { to: "changes_needed", reason })) && setReason("")}>
                        Ask the customer for changes
                      </button>
                    )}
                    {canDecline && (
                      <button
                        className={`${btn} border border-badge-discount text-badge-discount`}
                        disabled={busy !== null || reason.trim().length < 3}
                        onClick={async () => confirm("Reject this request? The customer is told the reason.") && (await act("move", { to: "rejected", reason })) && setReason("")}
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Request */}
            <section className="bg-surface-card rounded-xl border border-border-light p-4 flex flex-col gap-3">
              <h3 className={sectionTitle}>Request</h3>
              <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                <dt className="text-text-muted">Sport</dt><dd className="capitalize">{o.sport}</dd>
                <dt className="text-text-muted">Quantity</dt><dd className="tabular-nums">{o.quantity}</dd>
                <dt className="text-text-muted">Fabric</dt><dd>{o.fabric_name}</dd>
                <dt className="text-text-muted">Options</dt>
                <dd>{chosenText(o.estimate_breakdown, o.collar) || [o.sleeve === "full" ? "full sleeve" : "half sleeve", o.collar === "polo" ? "polo (collar)" : o.collar === "v" ? "T-shirt (V neck)" : "T-shirt (no collar)", o.with_names && "names", o.with_numbers && "numbers", o.with_logo && `logo${logoTypeOf(o) ? `: ${LOGO_LABEL[logoTypeOf(o)!]}` : ""}`, o.with_shorts && "shorts"].filter(Boolean).join(" · ")}</dd>
                <dt className="text-text-muted">Needed by</dt>
                <dd>{o.needed_by ?? "no date"} {o.is_rush && <span className="ml-1 text-[10px] font-bold uppercase bg-amber-100 text-amber-800 rounded px-1.5 py-0.5">Urgent</span>}</dd>
                <dt className="text-text-muted">Estimate</dt><dd className="tabular-nums">{taka(o.estimated_price)}</dd>
                {o.final_price !== null && (<><dt className="text-text-muted">Final price</dt><dd className="tabular-nums font-semibold">{taka(o.final_price)} + delivery {taka(o.delivery_charge)}</dd></>)}
                {o.final_price !== null && Math.round(o.final_price - o.estimated_price) > 0 && (<><dt className="text-text-muted">Above the estimate</dt><dd className="tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">+{taka(Math.round(o.final_price - o.estimated_price))}</dd></>)}
              </dl>
              {o.notes && <p className="text-sm whitespace-pre-line bg-surface-subtle rounded p-2">{o.notes}</p>}

              {o.source === "template" && o.design.pattern && (
                <div className="flex flex-col gap-2">
                  <div className="flex gap-3 items-start">
                    <div className="w-44 bg-surface-subtle rounded-lg p-2">
                      <JerseyPreview pattern={o.design.pattern as Pattern} colors={o.design.colors ?? []} side={side} sleeve={o.sleeve} teamName={o.design.team_name} name={o.design.name} number={o.design.number} logo={data.logo_url} className="w-full h-auto" />
                    </div>
                    <div className="text-xs flex flex-col gap-1.5">
                      <button className={outline} onClick={() => setSide(side === "front" ? "back" : "front")}>Show {side === "front" ? "back" : "front"}</button>
                      <p>Pattern: <strong>{o.design.pattern}</strong></p>
                      <p className="flex items-center gap-1.5">
                        Colours:
                        {(o.design.colors ?? []).map((c) => (
                          <span key={c} className="inline-flex items-center gap-1 tabular-nums"><span className="w-4 h-4 rounded border border-border-light" style={{ background: c }} />{c}</span>
                        ))}
                      </p>
                      {o.design.team_name && <p>Team: <strong>{o.design.team_name}</strong></p>}
                      {data.preview_url && <a href={data.preview_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">What the customer saw (PNG)</a>}
                      {data.logo_url && <a href={data.logo_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Logo file</a>}
                    </div>
                  </div>
                </div>
              )}

              {o.items.length > 0 && <OrderDesigns order={o} fileHref={(i) => `/api/custom-jersey/file?id=${o.id}&i=${i}`} />}

              {o.files.length > 0 && o.items.length === 0 && (
                <ul className="flex flex-col gap-1">
                  {o.files.map((f, i) => (
                    <li key={f.path}>
                      <a href={`/api/custom-jersey/file?id=${o.id}&i=${i}`} target="_blank" rel="noopener noreferrer" className="text-sm inline-flex items-center gap-1.5 underline underline-offset-2">
                        <Download className="w-3.5 h-3.5" /> {f.name} <span className="text-xs text-text-muted">({(f.size / 1024 / 1024).toFixed(1)} MB)</span>
                      </a>
                      {f.note && <span className="block text-xs text-text-muted ml-5">{f.note}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Team list */}
            {o.roster.length > 0 && (
              <section className="bg-surface-card rounded-xl border border-border-light p-4">
                <div className="flex items-center justify-between mb-2">
                  <h3 className={`${sectionTitle} mb-0`}>Team list ({o.roster.length})</h3>
                  <button className={outline} onClick={exportRoster}><Download className="w-3.5 h-3.5" /> CSV</button>
                </div>
                <p className="text-xs mb-2 tabular-nums">{sizeSummary(o.roster).map(([s, n]) => `${s}: ${n}`).join(" · ")}</p>
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-[11px] uppercase text-text-muted"><th>#</th><th>Name</th><th>No.</th><th>Size</th><th>Sleeve</th>{o.items.length > 0 && <><th>Pant</th><th>Design</th></>}</tr></thead>
                    <tbody>
                      {o.roster.map((r, i) => (
                        <tr key={r.id} className="border-t border-border-light">
                          <td className="py-1 text-text-muted tabular-nums">{i + 1}</td><td>{r.player_name}</td><td className="tabular-nums">{r.player_number}</td><td>{sizeLabel(r)}{measureText(r) && <span className="block text-[11px] text-text-muted">{measureText(r)}</span>}</td><td>{r.sleeve}</td>{o.items.length > 0 && <><td>{r.pant_size ?? ""}</td><td className="text-xs text-text-muted">{designTitle(r.item_id)}</td></>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Mockups sent */}
            {o.mockups.length > 0 && (
              <section className="bg-surface-card rounded-xl border border-border-light p-4">
                <h3 className={sectionTitle}>Mockups sent</h3>
                {o.mockups.map((m) => (
                  <div key={m.id} className="mb-3 last:mb-0">
                    <p className="text-xs text-text-muted mb-1">v{m.version} · {new Date(m.created_at).toLocaleString("en-GB")}{m.note ? ` · ${m.note}` : ""}</p>
                    <div className="flex flex-wrap gap-2">
                      {m.images.map((src) => (
                        <a key={src} href={src} target="_blank" rel="noopener noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={src} alt="" className="w-20 h-20 object-cover rounded border border-border-light" />
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* Production */}
            <section className="bg-surface-card rounded-xl border border-border-light p-4">
              <h3 className={sectionTitle}>Production</h3>
              <form
                className="grid sm:grid-cols-2 gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void act("update", { assigned_to: f.get("assigned_to"), due_date: f.get("due_date"), staff_note: f.get("staff_note") });
                }}
              >
                <label className="text-xs font-semibold flex flex-col gap-1">
                  Responsible
                  <select name="assigned_to" className={field} defaultValue={o.assigned_to ?? ""} key={`a-${o.assigned_to}`}>
                    <option value="">Nobody yet</option>
                    {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold flex flex-col gap-1">
                  Delivery date
                  <input name="due_date" type="date" className={field} defaultValue={o.due_date ?? ""} key={`d-${o.due_date}`} />
                </label>
                <label className="text-xs font-semibold flex flex-col gap-1 sm:col-span-2">
                  Staff note (the customer never sees this)
                  <textarea name="staff_note" className={field} rows={2} defaultValue={o.staff_note ?? ""} key={`n-${o.staff_note}`} />
                </label>
                <button type="submit" className={`${outline} justify-self-start`} disabled={busy !== null}>Save</button>
              </form>
            </section>

            {/* Payments */}
            <section className="bg-surface-card rounded-xl border border-border-light p-4 flex flex-col gap-3">
              <h3 className={sectionTitle}>Payments</h3>
              {o.final_price === null ? (
                <p className="text-sm text-text-muted">No price yet. Send it under Next step.</p>
              ) : (
                <p className="text-sm tabular-nums">
                  Total {taka(data.due.total)} · Advance {o.advance_amount === null ? "after the customer confirms" : taka(o.advance_amount)} · Paid <strong>{taka(data.due.paid)}</strong> · Left <strong>{taka(Math.max(0, data.due.total - data.due.paid))}</strong>
                </p>
              )}
              {o.final_price !== null && data.loyalty?.enabled && !["delivered", "rejected", "cancelled"].includes(o.status) && (() => {
                const rules = data.loyalty;
                const used = o.points_used ?? 0;
                // Balance as if this order's points were given back, so they can be changed.
                const max = maxRedeemable(o.final_price ?? 0, (data.points_balance ?? 0) + used, rules);
                if (!used && !max && !(data.points_balance ?? 0)) return null;
                return (
                  <div className="flex flex-wrap items-center gap-2 text-sm rounded-lg bg-surface-subtle px-3 py-2">
                    <span className="font-semibold">Points</span>
                    <span className="text-text-muted">customer has {data.points_balance ?? 0}</span>
                    {used > 0 ? (
                      <>
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{used} used: −{taka(o.points_discount ?? 0)}</span>
                        <button type="button" className={outline} disabled={busy !== null} onClick={() => act("points", { points: 0 })}>Give back</button>
                      </>
                    ) : max > 0 ? (
                      <button type="button" className={primary} disabled={busy !== null} onClick={() => act("points", { points: max })}>Use {max} points (−{taka(pointsValue(max, rules))})</button>
                    ) : (
                      <span className="text-xs text-text-muted">needs {rules.min_redeem}+ points; up to {rules.max_redeem_percent}% of the price</span>
                    )}
                  </div>
                );
              })()}
              {o.final_price !== null && (isBeforeApproval(o) || o.status === "approved") && (
                <AdvancePicker total={data.due.total} current={o.advance_amount} busy={busy !== null} onSave={(n) => act("update", { advance_amount: n })} />
              )}
              {o.payments.length > 0 && (
                <ul className="text-sm divide-y divide-border-light">
                  {o.payments.map((p) => (
                    <li key={p.id} className="py-1.5 flex flex-wrap gap-x-3 items-baseline">
                      <span className="tabular-nums font-semibold">{taka(p.amount)}</span>
                      <span>{p.kind} · {p.method}{p.trx_id ? ` · ${p.trx_id}` : ""}</span>
                      <span className={`text-xs ${p.status === "successful" ? "text-emerald-700" : "text-text-muted"}`}>{p.status}</span>
                      <span className="text-xs text-text-muted ml-auto">{new Date(p.created_at).toLocaleString("en-GB")}</span>
                      {p.note && <span className="basis-full text-xs text-text-muted">{p.note}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {takesMoney && data.due.total - data.due.paid > 0 && (
                <div className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3">
                  <label className="text-xs font-semibold flex flex-col gap-1">Amount ৳<input type="number" min={1} className={`${field} w-28`} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
                  <label className="text-xs font-semibold flex flex-col gap-1">
                    Paid by
                    <select className={field} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                      <option value="cash">Cash</option><option value="card">Card (shop machine)</option><option value="bkash">bKash (manual)</option><option value="nagad">Nagad (manual)</option><option value="bank">Bank</option><option value="cod">COD from courier</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold flex flex-col gap-1">TrxID / slip<input className={`${field} w-32`} value={pay.trx_id} onChange={(e) => setPay({ ...pay, trx_id: e.target.value })} /></label>
                  <button
                    className={primary}
                    disabled={busy !== null || !(Number(pay.amount) > 0)}
                    onClick={async () => confirm(`Record ${taka(Number(pay.amount))} received by ${pay.method}?`) && (await act("payment", { ...pay, amount: Number(pay.amount) })) && setPay({ amount: "", method: "cash", trx_id: "", note: "" })}
                  >
                    Record payment
                  </button>
                </div>
              )}
            </section>

            {/* Messages */}
            <section className="bg-surface-card rounded-xl border border-border-light p-4 flex flex-col gap-2">
              <h3 className={sectionTitle}>Messages</h3>
              {o.messages.length === 0 && <p className="text-sm text-text-muted">No messages.</p>}
              {o.messages.map((m) => (
                <div key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.author === "staff" ? "self-end bg-primary text-primary-foreground" : "self-start bg-surface-subtle"}`}>
                  <span className="block text-[10px] uppercase font-bold opacity-70">{m.author === "staff" ? "Staff" : "Customer"} · {new Date(m.created_at).toLocaleString("en-GB")}</span>
                  <span className="whitespace-pre-line break-words">{m.body}</span>
                </div>
              ))}
              <form className="flex gap-2 mt-1" onSubmit={async (e) => { e.preventDefault(); if (reply.trim() && (await act("message", { body: reply }))) setReply(""); }}>
                <input className={`${field} flex-1`} placeholder="Reply (shown on the customer's order page)" value={reply} onChange={(e) => setReply(e.target.value)} />
                <button type="submit" className={outline} disabled={busy !== null || !reply.trim()}>Send</button>
              </form>
            </section>

            {/* Gallery */}
            {["ready", "delivered"].includes(o.status) && (
              <section className="bg-surface-card rounded-xl border border-border-light p-4 flex flex-col gap-2">
                <h3 className={sectionTitle}>Gallery photo</h3>
                <div className="flex flex-wrap items-center gap-2">
                    <input className={`${field} flex-1 min-w-40`} placeholder="Caption (optional)" value={galleryCaption} onChange={(e) => setGalleryCaption(e.target.value)} />
                    <label className={`${outline} cursor-pointer`}>
                      {busy === "gallery" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />} Add a photo of the finished jersey
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { void addGalleryPhoto(e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                  </div>
              </section>
            )}

            {/* History */}
            <section className="bg-surface-card rounded-xl border border-border-light p-4">
              <h3 className={sectionTitle}>History</h3>
              <ul className="text-xs flex flex-col gap-1">
                {o.events.map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-x-2">
                    <span className="text-text-muted tabular-nums">{new Date(e.created_at).toLocaleString("en-GB")}</span>
                    <strong>{e.from_status === e.to_status ? "Edited" : STATUS_LABEL[e.to_status as CustomOrderStatus] ?? e.to_status}</strong>
                    <span className="text-text-muted">by {e.actor}{e.note ? ` · ${e.from_status === e.to_status ? e.note.replace(/^Edited: /, "") : e.note}` : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

/** POS orders made from the option lists keep what was picked, with names, in estimate_breakdown.choices. */
function chosenText(b: Record<string, unknown> | null | undefined, collar: string): string {
  const c = b?.choices as { sleeve?: { name_en: string } | null; collar?: { name_en: string } | null; extras?: { name_en: string }[]; logo?: { name_en: string } | null } | undefined;
  if (!c) return "";
  const type = collar === "polo" ? "polo" : "T-shirt";
  return [type, c.sleeve?.name_en, c.collar?.name_en, ...(c.extras ?? []).map((x) => x.name_en), c.logo ? `logo: ${c.logo.name_en}` : ""].filter(Boolean).join(" · ");
}

/** The advance for this order: 30%, 50%, any amount, or none. Customers often pay 30%, sometimes 50%. */
function AdvancePicker({ total, current, busy, onSave }: { total: number; current: number | null; busy: boolean; onSave: (amount: number) => Promise<boolean> }) {
  const [own, setOwn] = useState("");
  const of = (p: number) => Math.ceil((total * p) / 100);
  const chip = (on: boolean) => `h-8 px-2.5 rounded border text-xs font-semibold tabular-nums ${on ? "border-primary bg-primary/10 text-on-surface" : "border-border-light bg-surface-card hover:border-primary"}`;
  const choices = [30, 50].map((p) => ({ label: `${p}% · ${taka(of(p))}`, amount: of(p) }));
  const ownAmount = own === "" ? null : Math.round(Number(own));
  const ownOk = ownAmount !== null && Number.isFinite(ownAmount) && ownAmount >= 0 && ownAmount <= total;
  return (
    <div className="flex flex-col gap-1.5 border-t border-border-light pt-3">
      <span className="text-xs font-semibold">Advance {current === null ? "(settings % when the customer confirms)" : `now ${taka(current)}`}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {choices.map((c) => (
          <button key={c.label} type="button" className={chip(current === c.amount)} disabled={busy} onClick={() => void onSave(c.amount)}>{c.label}</button>
        ))}
        <button type="button" className={chip(current === 0)} disabled={busy} onClick={() => void onSave(0)}>No advance</button>
        <input type="number" min={0} max={total} placeholder="Other ৳" className={`${field} w-24 h-8`} value={own} onChange={(e) => setOwn(e.target.value)} />
        <button type="button" className={chip(false)} disabled={busy || !ownOk} onClick={() => ownAmount !== null && void onSave(ownAmount).then((ok) => ok && setOwn(""))}>Set</button>
      </div>
    </div>
  );
}

type RosterEdit = { id: string; player_name: string; player_number: string; size: string; sleeve: "short" | "full"; pant_size?: string };

/** Fix mistakes in what was taken: customer, delivery, date, notes and the team list. The server logs every change. */
function EditDetails({ order: o, busy, onCancel, onSave }: { order: CustomOrderDetail; busy: boolean; onCancel: () => void; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [f, setF] = useState({
    customer_name: o.customer_name,
    customer_phone: o.customer_phone,
    customer_email: o.customer_email ?? "",
    delivery_method: o.delivery_method,
    delivery_zone: o.delivery_zone ?? "dhaka",
    delivery_address: o.delivery_address ?? "",
    needed_by: o.needed_by ?? "",
    notes: o.notes ?? "",
  });
  const [roster, setRoster] = useState<RosterEdit[]>(() =>
    o.roster.map((r) => ({ id: r.id, player_name: r.player_name ?? "", player_number: r.player_number ?? "", size: r.size, sleeve: r.sleeve, ...("pant_size" in r ? { pant_size: r.pant_size ?? "" } : {}) }))
  );
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const setRow = (i: number, patch: Partial<RosterEdit>) => setRoster((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const sizes = [...new Set<string>([...SIZES, ...BOYS_CHART_SIZES, ...BOYS_SIZES, "CUSTOM"])];
  const label = "text-xs font-semibold flex flex-col gap-1";

  return (
    <form
      className="mt-3 flex flex-col gap-3 bg-surface-subtle/50 rounded-lg p-3 border border-border-light"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({ ...f, delivery_zone: f.delivery_method === "pickup" ? null : f.delivery_zone, roster });
      }}
    >
      <div className="grid sm:grid-cols-2 gap-3">
        <label className={label}>Name<input className={field} value={f.customer_name} onChange={set("customer_name")} required minLength={2} /></label>
        <label className={label}>Phone<input className={`${field} tabular-nums`} value={f.customer_phone} onChange={set("customer_phone")} required inputMode="tel" /></label>
        <label className={label}>Email<input className={field} type="email" value={f.customer_email} onChange={set("customer_email")} /></label>
        <label className={label}>Needed by<input className={field} type="date" value={f.needed_by} onChange={set("needed_by")} /></label>
        <label className={label}>
          Delivery
          <select className={field} value={f.delivery_method} onChange={set("delivery_method")}>
            <option value="delivery">Delivery</option>
            <option value="pickup">Collects from the shop</option>
          </select>
        </label>
        {f.delivery_method === "delivery" && (
          <label className={label}>
            Area
            <select className={field} value={f.delivery_zone} onChange={set("delivery_zone")}>
              <option value="dhaka">Inside Dhaka</option>
              <option value="outside">Outside Dhaka</option>
            </select>
          </label>
        )}
      </div>
      {f.delivery_method === "delivery" && (
        <label className={label}>Address<textarea className={field} rows={2} value={f.delivery_address} onChange={set("delivery_address")} /></label>
      )}
      <label className={label}>Customer notes<textarea className={field} rows={3} value={f.notes} onChange={set("notes")} /></label>
      <p className="text-[11px] text-text-muted">Changing the area does not change the delivery charge; set that under Payments if needed.</p>

      {roster.length > 0 && (
        <div>
          <p className="text-xs font-semibold mb-1">Team list</p>
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase text-text-muted"><th>#</th><th>Name</th><th>No.</th><th>Size</th><th>Sleeve</th>{roster.some((r) => r.pant_size !== undefined) && <th>Pant</th>}</tr></thead>
              <tbody>
                {roster.map((r, i) => (
                  <tr key={r.id} className="border-t border-border-light">
                    <td className="py-1 pr-1 text-text-muted tabular-nums">{i + 1}</td>
                    <td className="pr-1"><input className={`${field} w-full py-1`} value={r.player_name} maxLength={40} onChange={(e) => setRow(i, { player_name: e.target.value })} /></td>
                    <td className="pr-1"><input className={`${field} w-14 py-1 tabular-nums`} value={r.player_number} maxLength={4} onChange={(e) => setRow(i, { player_number: e.target.value })} /></td>
                    <td className="pr-1">
                      <select className={`${field} py-1`} value={r.size} onChange={(e) => setRow(i, { size: e.target.value })}>
                        {!sizes.includes(r.size) && <option value={r.size}>{r.size}</option>}
                        {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td className="pr-1">
                      <select className={`${field} py-1`} value={r.sleeve} onChange={(e) => setRow(i, { sleeve: e.target.value as RosterEdit["sleeve"] })}>
                        <option value="short">short</option>
                        <option value="full">full</option>
                      </select>
                    </td>
                    {r.pant_size !== undefined && <td><input className={`${field} w-16 py-1`} value={r.pant_size} maxLength={12} onChange={(e) => setRow(i, { pant_size: e.target.value })} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex gap-2 justify-end">
        <button type="button" className={outline} disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className={primary} disabled={busy}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Save changes</button>
      </div>
    </form>
  );
}
