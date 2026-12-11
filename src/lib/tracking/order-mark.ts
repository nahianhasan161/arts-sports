"use client";

/**
 * Which orders were placed (or paid) in this browser, so the browser half of
 * Lead / Purchase is sent from here only, once. Without it every new browser
 * that opened an order page sent the event again: the shop's staff, the
 * customer on another phone, anyone with the link. After Meta's 48 h dedupe
 * window each of those counted as a new sale. The server half (order and
 * payment code) does not depend on this.
 *
 * localStorage: the online payment may leave the site and come back.
 */
const KEY = "as_new_orders";
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

type Marks = Record<string, number>;

function read(): Marks {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Marks) : {};
  } catch {
    return {};
  }
}

function write(marks: Marks) {
  try {
    const now = Date.now();
    const kept = Object.fromEntries(Object.entries(marks).filter(([, at]) => now - at < MAX_AGE_MS));
    window.localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Storage blocked: the server still reports the order.
  }
}

/** Call when this browser placed the order, or started paying for it. */
export function markOrder(event: "Lead" | "Purchase", orderId: string) {
  if (typeof window === "undefined") return;
  write({ ...read(), [`${event}:${orderId}`]: Date.now() });
}

/** True once: the order was placed / paid here and its event not yet sent. */
export function takeOrderMark(event: "Lead" | "Purchase", orderId: string): boolean {
  if (typeof window === "undefined") return false;
  const marks = read();
  const key = `${event}:${orderId}`;
  if (!marks[key] || Date.now() - marks[key] > MAX_AGE_MS) return false;
  delete marks[key];
  write(marks);
  return true;
}
