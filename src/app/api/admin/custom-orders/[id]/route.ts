import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { publicUrlFor } from "@/lib/media/storage";
import { isStaffImagePath } from "@/lib/custom-jersey/files";
import {
  customerLink,
  dueFor,
  findOrder,
  loadDetail,
  logOrderEdit,
  moveOrder,
  notifyCustomOrder,
  queueIfAdvanceCovered,
  recordManualPayment,
  stageLabel,
  type OrderRow,
} from "@/lib/custom-jersey/server";
import { parseAdvance } from "@/lib/custom-jersey/pricing";
import { normalizeBdPhone } from "@/lib/phone";
import { canSendMockup, canSendPrice, CLOSED, isBeforeApproval, MOCKUP_STAGE, orderTotal, staffMoves, STATUSES, type CustomOrderStatus } from "@/lib/custom-jersey/types";
import { formatMoney, resolveLocale } from "@/i18n";
import { loadLoyaltyRules } from "@/lib/loyalty-server";
import { POINTS_NOT_SET_UP, explainPointsError, pointsNotSetUp } from "@/lib/loyalty";

/**
 * GET   /api/admin/custom-orders/<id>   everything about one order
 * PATCH /api/admin/custom-orders/<id>   { action }
 *         move          { to, reason? }                 next step, send back, reject
 *         send_price    { final_price }               the customer confirms it, then pays the advance
 *         send_mockup   { images: paths[], note? }    after the queue; the price is already confirmed
 *         update        { final_price?, delivery_charge?, advance_amount?, assigned_to?, due_date?, staff_note? }
 *                       advance_amount: 0..total (0 = no advance); only until production starts
 *         edit          { customer_name?, customer_phone?, customer_email?, delivery_method?, delivery_zone?,
 *                         delivery_address?, needed_by?, notes?, roster?: [{ id, player_name, player_number, size, sleeve, pant_size? }] }
 *                       fix mistakes in what was taken; every change is written to History
 *         message       { body }
 *         payment       { amount, method, kind?, trx_id?, note? }   cash/card/wallet taken by staff
 *         gallery_add   { image: path, caption? }       needs the customer's consent
 *         points        { points }                      loyalty points off the price (0 = give them back)
 */

const FIELD_LABEL: Record<string, string> = {
  customer_name: "name",
  customer_phone: "phone",
  customer_email: "email",
  delivery_method: "delivery",
  delivery_zone: "area",
  delivery_address: "address",
  needed_by: "needed by",
  notes: "notes",
  final_price: "final price",
  delivery_charge: "delivery charge",
  advance_amount: "advance",
  assigned_to: "responsible",
  due_date: "due date",
  staff_note: "staff note",
};

/** "label: old → new" for every field the patch really changes. */
function diffFields(before: Record<string, unknown>, patch: Record<string, unknown>): string[] {
  const show = (v: unknown) => {
    if (v === null || v === undefined || v === "") return "—";
    const s = String(v);
    return s.length > 80 ? `${s.slice(0, 80)}…` : s;
  };
  const same = (a: unknown, b: unknown) =>
    (a ?? "") === (b ?? "") || (typeof b === "number" && a !== null && a !== undefined && Number(a) === b);
  return Object.entries(patch)
    .filter(([k, v]) => !same(before[k], v))
    .map(([k, v]) => (k === "notes" || k === "staff_note" || k === "assigned_to" ? `${FIELD_LABEL[k] ?? k}: changed` : `${FIELD_LABEL[k] ?? k}: ${show(before[k])} → ${show(v)}`));
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const PAY_METHODS = ["cash", "card", "bkash", "nagad", "bank", "cod"];

async function respond(order: OrderRow) {
  const fresh = (await findOrder({ id: order.id })) ?? order;
  const db = getServiceSupabase();
  const [detail, loyalty, customer] = await Promise.all([
    loadDetail(fresh, "staff"),
    loadLoyaltyRules(db),
    fresh.customer_id ? db.from("customers").select("points_balance").eq("id", fresh.customer_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return NextResponse.json({
    loyalty,
    points_balance: Number((customer.data as { points_balance?: number } | null)?.points_balance ?? 0),
    order: detail,
    due: dueFor(fresh, detail.paid_total),
    customer_link: customerLink(fresh.access_token),
    preview_url: typeof fresh.design?.preview_path === "string" ? publicUrlFor(fresh.design.preview_path) : null,
    logo_url: typeof fresh.design?.logo_path === "string" ? publicUrlFor(fresh.design.logo_path) : null,
  });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("custom_orders.manage");
    const { id } = await params;
    const order = await findOrder({ id });
    if (!order) return bad("Not found", 404);
    return await respond(order);
  } catch (error) {
    return handleAdminError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission("custom_orders.manage");
    const { id } = await params;
    const b = (await request.json()) as Record<string, unknown>;
    const order = await findOrder({ id });
    if (!order) return bad("Not found", 404);

    const db = getServiceSupabase(user);
    const staff = { kind: "staff" as const, id: user.id };
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const stale = () => bad("Someone else changed this order. Reload it.", 409);
    const locale = resolveLocale(order.locale);

    switch (b.action) {
      case "move": {
        const to = STATUSES.find((s) => s === b.to) as CustomOrderStatus | undefined;
        if (!to || !staffMoves(order).includes(to)) {
          return bad(`An order that is "${order.status}" cannot be moved to "${String(b.to)}"`);
        }
        const reason = text(b.reason, 1000);
        if ((to === "rejected" || to === "changes_needed") && reason.length < 3) return bad("Give the reason: the customer will read it");
        // Handing over with money still due needs a second click (e.g. the courier collects it).
        if (to === "delivered" && b.allow_due !== true) {
          const left = dueFor(order, (await loadDetail(order, "staff")).paid_total);
          const owed = Math.round((left.total - left.paid) * 100) / 100;
          if (owed > 0.001) {
            return NextResponse.json(
              { error: `${formatMoney(owed, "en")} is still to be paid on this order`, code: "due_left", due_left: owed },
              { status: 409 }
            );
          }
        }
        // Printing without the customer's own OK on their page: say so in the history.
        const skipped = to === "printing" && (order.status === "queued" || MOCKUP_STAGE.includes(order.status));
        if (!(await moveOrder(order, to, staff, { reason: reason || null, note: skipped ? "Design OK noted by staff" : null }))) return stale();

        if (to === "changes_needed") await notifyCustomOrder(order, "custom_changes_needed", { reason });
        else if (to === "rejected") await notifyCustomOrder(order, "custom_rejected", { reason });
        else if (to === "ready") {
          const detail = await loadDetail(order, "staff");
          const due = dueFor({ ...order, status: to }, detail.paid_total);
          await notifyCustomOrder(order, "custom_ready", { amount: formatMoney(due.payable, locale) });
        } else if (to === "delivered") await notifyCustomOrder(order, "custom_delivered");
        else if (["cutting", "printing", "sewing", "qc"].includes(to)) {
          await notifyCustomOrder(order, "custom_stage", { stage: stageLabel(to, order.locale) });
        }
        break;
      }

      case "send_price": {
        if (!canSendPrice(order)) return bad("The price can only be sent before the customer has confirmed it");
        const finalPrice = Number(b.final_price);
        if (!Number.isFinite(finalPrice) || finalPrice <= 0 || finalPrice > 10_000_000) return bad("Enter the final price");
        if (!(await moveOrder(order, "price_sent", staff, { reason: null, note: `Final price ৳${finalPrice}`, patch: { final_price: finalPrice } }))) return stale();
        await notifyCustomOrder(order, "custom_price_ready", { total: formatMoney(orderTotal({ ...order, final_price: finalPrice }), locale) });
        break;
      }

      case "send_mockup": {
        if (!canSendMockup(order)) return bad("The mockup is sent after the customer has confirmed the price and the order is in the queue");
        const images = (Array.isArray(b.images) ? b.images : []).filter(isStaffImagePath).slice(0, 8);
        if (images.length === 0) return bad("Upload at least one mockup image");

        const { data: last } = await db.from("custom_order_mockups").select("version").eq("custom_order_id", order.id).order("version", { ascending: false }).limit(1);
        const version = (last?.[0]?.version ?? 0) + 1;
        const { error } = await db.from("custom_order_mockups").insert({
          custom_order_id: order.id,
          version,
          images: images.map((p) => publicUrlFor(p)),
          note: text(b.note, 1000) || null,
          created_by: user.id,
        });
        if (error) return bad(error.message, 500);
        // The queue means the price is confirmed; an old row without the time gets its order date (what the report uses too).
        const patch = order.status === "queued" && !order.approved_at ? { approved_at: order.created_at } : {};
        if (!(await moveOrder(order, "mockup_sent", staff, { reason: null, note: `Mockup v${version}`, patch }))) return stale();
        await notifyCustomOrder(order, "custom_mockup_ready");
        break;
      }

      case "update": {
        const patch: Record<string, unknown> = {};
        if (b.final_price !== undefined || b.delivery_charge !== undefined) {
          // The price the customer confirmed is the price.
          if (!isBeforeApproval(order)) return bad("The price cannot be changed after the customer has confirmed");
          if (b.final_price !== undefined) {
            const n = Number(b.final_price);
            if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return bad("Final price is not a valid amount");
            patch.final_price = n;
          }
          if (b.delivery_charge !== undefined) {
            const n = Number(b.delivery_charge);
            if (!Number.isFinite(n) || n < 0 || n > 100_000) return bad("Delivery charge is not a valid amount");
            patch.delivery_charge = n;
          }
        }
        let advanceSet = false;
        if (b.advance_amount !== undefined) {
          if (!isBeforeApproval(order) && order.status !== "approved") return bad("The advance cannot be changed once production has started");
          const total = orderTotal({
            final_price: (patch.final_price as number | undefined) ?? order.final_price,
            delivery_charge: (patch.delivery_charge as number | undefined) ?? order.delivery_charge,
            points_discount: order.points_discount,
          });
          const n = parseAdvance(b.advance_amount, total);
          if (n === undefined || Number.isNaN(n)) return bad("The advance must be between ৳0 and the order total");
          patch.advance_amount = n;
          advanceSet = true;
        }
        if (b.assigned_to !== undefined) patch.assigned_to = typeof b.assigned_to === "string" && b.assigned_to ? b.assigned_to : null;
        if (b.due_date !== undefined) {
          const d = text(b.due_date, 10);
          if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return bad("Due date is not a valid date");
          patch.due_date = d || null;
        }
        if (b.staff_note !== undefined) patch.staff_note = text(b.staff_note, 2000) || null;
        if (Object.keys(patch).length === 0) return bad("Nothing to change");
        const { error } = await db.from("custom_orders").update(patch).eq("id", order.id);
        if (error) return bad(error.message, 500);
        await logOrderEdit(order, staff, diffFields(order as unknown as Record<string, unknown>, patch));
        // Waiting for an advance that is now 0 (or already paid): start production.
        if (advanceSet && order.status === "approved") {
          const note = Number(patch.advance_amount) === 0 ? "No advance" : "Advance changed; already paid";
          if (await queueIfAdvanceCovered(order.id, staff, note)) {
            await notifyCustomOrder(order, "custom_stage", { stage: stageLabel("queued", order.locale) });
          }
        }
        break;
      }

      case "edit": {
        if (CLOSED.includes(order.status)) return bad("A finished or cancelled order cannot be edited");
        const patch: Record<string, unknown> = {};
        if (b.customer_name !== undefined) {
          const v = text(b.customer_name, 120);
          if (v.length < 2) return bad("Enter the customer's name");
          patch.customer_name = v;
        }
        if (b.customer_phone !== undefined) {
          const v = normalizeBdPhone(text(b.customer_phone, 20));
          if (!v) return bad("Phone must look like 01XXXXXXXXX");
          patch.customer_phone = v;
        }
        if (b.customer_email !== undefined) {
          const v = text(b.customer_email, 200);
          if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return bad("Email is not valid");
          patch.customer_email = v || null;
        }
        if (b.delivery_method !== undefined) {
          if (b.delivery_method !== "delivery" && b.delivery_method !== "pickup") return bad("Choose delivery or pickup");
          patch.delivery_method = b.delivery_method;
        }
        if (b.delivery_zone !== undefined) {
          if (b.delivery_zone !== null && b.delivery_zone !== "" && b.delivery_zone !== "dhaka" && b.delivery_zone !== "outside") return bad("Choose the delivery area");
          patch.delivery_zone = b.delivery_zone || null;
        }
        if (b.delivery_address !== undefined) patch.delivery_address = text(b.delivery_address, 500) || null;
        if (b.needed_by !== undefined) {
          const d = text(b.needed_by, 10);
          if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return bad("Needed-by is not a valid date");
          patch.needed_by = d || null;
        }
        if (b.notes !== undefined) patch.notes = text(b.notes, 4000) || null;

        const changes = diffFields(order as unknown as Record<string, unknown>, patch);
        for (const k of Object.keys(patch)) if (!changes.some((c) => c.startsWith(`${FIELD_LABEL[k] ?? k}:`))) delete patch[k];

        // Team list: change name / number / size / sleeve / pant of existing rows.
        const rosterUpdates: { id: string; row: Record<string, unknown> }[] = [];
        if (Array.isArray(b.roster)) {
          const detail = await loadDetail(order, "staff");
          const byId = new Map(detail.roster.map((r, i) => [r.id, { r, n: i + 1 }]));
          for (const raw of b.roster.slice(0, 2000) as Record<string, unknown>[]) {
            const hit = byId.get(String(raw?.id ?? ""));
            if (!hit) continue;
            const row: Record<string, unknown> = {};
            const diffs: string[] = [];
            const set = (key: string, label: string, v: unknown, old: unknown) => {
              if ((v ?? "") === (old ?? "")) return;
              row[key] = v;
              diffs.push(`${label} ${old || "—"} → ${v || "—"}`);
            };
            if (raw.player_name !== undefined) set("player_name", "name", text(raw.player_name, 40) || null, hit.r.player_name);
            if (raw.player_number !== undefined) set("player_number", "no.", text(raw.player_number, 4) || null, hit.r.player_number);
            if (raw.size !== undefined) {
              const v = text(raw.size, 12);
              if (!v) return bad(`Row ${hit.n}: choose a size`);
              set("size", "size", v, hit.r.size);
            }
            if (raw.sleeve !== undefined) {
              if (raw.sleeve !== "short" && raw.sleeve !== "full") return bad(`Row ${hit.n}: sleeve must be short or full`);
              set("sleeve", "sleeve", raw.sleeve, hit.r.sleeve);
            }
            if (raw.pant_size !== undefined && "pant_size" in hit.r) set("pant_size", "pant", text(raw.pant_size, 12) || null, hit.r.pant_size);
            if (diffs.length) {
              rosterUpdates.push({ id: hit.r.id, row });
              changes.push(`player ${hit.n}: ${diffs.join(", ")}`);
            }
          }
        }

        if (changes.length === 0) return bad("Nothing to change");
        if (Object.keys(patch).length) {
          const { error } = await db.from("custom_orders").update(patch).eq("id", order.id).eq("status", order.status);
          if (error) return bad(error.message, 500);
        }
        for (const u of rosterUpdates) {
          const { error } = await db.from("custom_order_roster").update(u.row).eq("id", u.id).eq("custom_order_id", order.id);
          if (error) return bad(error.message, 500);
        }
        await logOrderEdit(order, staff, changes);
        break;
      }

      case "message": {
        const body = text(b.body, 2000);
        if (!body) return bad("Write a message first");
        const { error } = await db.from("custom_order_messages").insert({ custom_order_id: order.id, author: "staff", author_id: user.id, body });
        if (error) return bad(error.message, 500);
        break;
      }

      case "payment": {
        if (isBeforeApproval(order) || ["rejected", "cancelled"].includes(order.status)) {
          return bad("Money is taken only after the customer has confirmed the price");
        }
        const amount = Number(b.amount);
        const method = text(b.method, 20);
        if (!Number.isFinite(amount) || amount <= 0) return bad("Enter the amount");
        if (!PAY_METHODS.includes(method)) return bad("Choose how it was paid");
        const detail = await loadDetail(order, "staff");
        const due = dueFor(order, detail.paid_total);
        if (amount > due.total - due.paid + 0.001) return bad(`That is more than what is left to pay (${formatMoney(due.total - due.paid, "en")})`);
        const kind = b.kind === "advance" || b.kind === "balance" || b.kind === "other" ? b.kind : due.kind;
        try {
          await recordManualPayment({ order, amount, method, kind, trxId: text(b.trx_id, 60), note: text(b.note, 300), staffId: user.id });
        } catch (err) {
          return bad(err instanceof Error ? err.message : "Could not record the payment");
        }
        break;
      }

      case "gallery_add": {
        // Only with the customer's permission (roadmap 3.4).
        if (!isStaffImagePath(b.image)) return bad("Upload the photo first");
        const { error } = await db.from("custom_gallery").insert({
          custom_order_id: order.id,
          image_url: publicUrlFor(b.image),
          caption: text(b.caption, 200) || null,
          sport: order.sport,
        });
        if (error) return bad(error.message, 500);
        break;
      }

      case "points": {
        const points = Math.max(0, Math.floor(Number(b.points) || 0));
        const { error } = await db.rpc("custom_order_use_points", { p: { actor: user.id, order_id: order.id, points } });
        if (error) {
          if (pointsNotSetUp(error.message)) return bad(POINTS_NOT_SET_UP, 500);
          return bad(explainPointsError(error.message) ?? (error.message === "not_payable" ? "Set the price first; points can't be used on a finished or cancelled order." : error.message));
        }
        break;
      }

      default:
        return bad("Unknown action");
    }
    return await respond(order);
  } catch (error) {
    return handleAdminError(error);
  }
}
