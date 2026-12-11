import { NextRequest, NextResponse, after } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { normalizeBdPhone } from "@/lib/phone";
import { RELAYED_EVENTS, type RelayedEvent } from "@/lib/tracking/config";
import { browserIds, sendServerEvent, serverTrackingStatus } from "@/lib/tracking/server";

/**
 * POST /api/e   the server half of a shop event (product view, search, cart,
 *               checkout started, contact, sign-up). The browser tags send the same event with
 *               the same id, and Meta / TikTok keep one (lib/tracking/events.ts).
 *               Never Lead or Purchase: only the order and payment code may
 *               report those. Nothing is stored.
 * GET  /api/e   which platforms have their keys (true / false, no values).
 *
 * The path is short and plain on purpose: ad blockers stop "track" and "pixel".
 */
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, max: number) => Math.min(max, Math.max(0, Number(v) || 0));
const BOT = /(?<!cu)bot|crawl|spider|slurp|facebookexternalhit|bingpreview|headless|lighthouse|curl|wget|python/i;
const done = (status = 204) => new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  // Only our own pages: a browser names the sending site here and a page cannot change it.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  if (!origin || origin.replace(/^https?:\/\//, "") !== host) return done(403);
  if (BOT.test(request.headers.get("user-agent") ?? "bot")) return done();
  if (!checkRateLimit(request, "event").allowed) return done(429);

  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return done(400);
  }
  const name = RELAYED_EVENTS.find((e) => e === b.event) as RelayedEvent | undefined;
  const eventId = s(b.id, 64);
  if (!name || !/^[\w-]{8,64}$/.test(eventId)) return done(400);

  const items = (Array.isArray(b.items) ? b.items.slice(0, 30) : []).flatMap((raw) => {
    const i = (raw ?? {}) as Record<string, unknown>;
    const id = s(i.id, 64);
    return /^[\w-]+$/.test(id) ? [{ id, quantity: Math.max(1, Math.floor(num(i.quantity, 1000))), price: num(i.price, 1_000_000) }] : [];
  });
  const url = s(b.url, 500);
  const email = s(b.email, 200);

  const event = {
    name,
    eventId,
    value: num(b.value, 10_000_000),
    items,
    contentName: s(b.name, 100) || undefined,
    searchTerm: name === "Search" ? s(b.search, 100) || undefined : undefined,
    user: { phone: normalizeBdPhone(s(b.phone, 30)), email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null },
    ids: {
      ...browserIds(request.headers),
      device_id: s(b.device, 64).replace(/[^a-zA-Z0-9-]/g, "") || null,
      ...(url.startsWith(`${origin}/`) ? { source_url: url } : {}),
    },
  };
  after(() => sendServerEvent(event));
  return done();
}

export function GET() {
  return NextResponse.json(serverTrackingStatus(), { headers: { "Cache-Control": "no-store" } });
}
