"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderConfirmedView } from "./OrderConfirmedView";
import type { ConfirmationData } from "@/lib/orders/confirmation-types";

const noop = () => () => {};
/** "/order/<id>/confirmed?payment=<id>" → ids, read from the address bar (the saved shell is the same for every order). */
const readAddress = () => {
  const m = /^\/order\/([^/]+)\/confirmed\/?$/.exec(window.location.pathname);
  const payment = new URLSearchParams(window.location.search).get("payment") ?? "";
  return m ? `${decodeURIComponent(m[1])}|${payment}` : "|";
};

export function OrderConfirmedLoader() {
  const address = useSyncExternalStore(noop, readAddress, () => "");
  const [state, setState] = useState<{ key: string; data: ConfirmationData | null; missing?: boolean; failed?: boolean } | null>(null);

  const load = useCallback(async (key: string) => {
    const [id, payment] = key.split("|");
    if (!id) return setState({ key, data: null, missing: true });
    const qs = payment ? `?payment=${encodeURIComponent(payment)}` : "";
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(id)}/confirmation${qs}`, { cache: "no-store" });
      if (res.status === 404) return setState({ key, data: null, missing: true });
      if (!res.ok) throw new Error(String(res.status));
      setState({ key, data: (await res.json()) as ConfirmationData });
    } catch {
      setState((prev) => (prev?.key === key && prev.data ? prev : { key, data: null, failed: true }));
    }
  }, []);

  useEffect(() => {
    if (!address) return;
    const id = setTimeout(() => void load(address), 0);
    return () => clearTimeout(id);
  }, [address, load]);

  // "Already sent the money? This page updates within a minute."
  const waiting =
    state?.data?.extras?.confirmation_status === "awaiting_payment" && state.data.order.status === "pending";
  useEffect(() => {
    if (!waiting || !address) return;
    const id = setInterval(() => void load(address.split("|")[0] + "|"), 20000);
    return () => clearInterval(id);
  }, [waiting, address, load]);

  if (state?.data) return <OrderConfirmedView data={state.data} />;
  if (state?.missing || state?.failed) {
    return (
      <div className="max-w-xl mx-auto px-space-base py-space-2xl text-center">
        <h1 className="font-display text-2xl uppercase font-bold text-primary mb-2">
          {state.missing ? "Order not found" : "Could not load your order"}
        </h1>
        <p className="text-sm text-text-muted mb-6">
          {state.missing
            ? "Check the link, or find your order with your phone number."
            : "Please check your connection and reload this page."}
        </p>
        <Link href="/track" className="sp-btn sp-pitch inline-flex py-3 text-xs font-bold font-display uppercase tracking-wider">
          Track your order
        </Link>
      </div>
    );
  }
  return (
    <div className="max-w-3xl mx-auto px-space-base py-space-2xl space-y-4" aria-busy="true">
      <Skeleton className="h-16 w-16 rounded-full mx-auto" />
      <Skeleton className="h-8 w-2/3 mx-auto" />
      <Skeleton className="h-48 w-full rounded-xl" />
      <Skeleton className="h-32 w-full rounded-xl" />
    </div>
  );
}
