"use client";

import { useEffect } from "react";
import { trackEvent, type EventItem } from "@/lib/tracking/events";
import { takeOrderMark } from "@/lib/tracking/order-mark";

const NO_ITEMS: EventItem[] = [];

/**
 * Browser half of the order event. The id is derived from the order, the
 * same one the server sends to the Conversions API, so Meta counts it once
 * and a reload does not count it again.
 */
export function OrderPixel({
  event,
  orderId,
  value,
  items = NO_ITEMS,
  contentName,
}: {
  event: "Purchase" | "Lead";
  orderId: string;
  value: number;
  /** Empty for a custom jersey: it is not in the catalogue. */
  items?: EventItem[];
  contentName?: string;
}) {
  useEffect(() => {
    // Only the browser that placed or paid the order, and only once (lib/tracking/order-mark.ts).
    if (!takeOrderMark(event, orderId)) return;
    trackEvent(event, { value, items, orderId, contentName }, `${event === "Purchase" ? "purchase" : "lead"}-${orderId}`);
  }, [event, orderId, value, items, contentName]);
  return null;
}
