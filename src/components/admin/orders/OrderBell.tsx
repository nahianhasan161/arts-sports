"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BellRing, Shirt, ShoppingCart, Volume2, VolumeX } from "lucide-react";
import { useT } from "@/i18n/client";
import { useToast } from "@/components/ui/toast";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useAdminAccess } from "@/components/admin/access";
import { ONLINE } from "@/components/admin/nav";
import { Dropdown } from "@/components/admin/shell/Menu";
import { dateTime } from "@/components/admin/pos/api";

/**
 * New-order alerts for staff: a bell with a count in both admin top bars, a
 * sound, a toast, and (once allowed) the computer's own pop-up while another
 * tab is in front.
 *
 * It asks Supabase straight from the browser (RLS: website orders = admins,
 * custom orders = custom_orders.manage), so it costs the site Worker nothing
 * on the free plan. Every 30 s while the tab is in front, every 2 min behind.
 * Works only while an admin page is open somewhere; nothing reaches a phone
 * that has no admin tab open.
 */

interface Alert {
  key: string;
  kind: "order" | "custom";
  label: string;
  name: string;
  total: number | null;
  awaitingPay: boolean;
  at: string;
  href: string;
}

const SEEN = "admin-orders-seen";
const RUNG = "admin-orders-rung";
const MUTED = "admin-orders-muted";
const FAST = 30_000;
const SLOW = 120_000;

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    // private window: alerts still work for this tab
  }
};

/** A short two-note chime, drawn with Web Audio (no sound file to download). */
function chime(ctx: AudioContext | null) {
  if (!ctx || ctx.state !== "running") return;
  const now = ctx.currentTime;
  [880, 1318.5].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const start = now + i * 0.18;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.5);
  });
}

export function OrderBell({ tone = "light" }: { tone?: "light" | "dark" }) {
  const { t } = useT();
  const { toast } = useToast();
  const router = useRouter();
  const { onlineItems } = useAdminAccess();
  const wantOrders = onlineItems.some((i) => i.id === "orders");
  const wantCustom = onlineItems.some((i) => i.id === "customOrders");
  const enabled = wantOrders || wantCustom;

  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [muted, setMuted] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const audio = useRef<AudioContext | null>(null);
  const busy = useRef(false);

  // Sound needs one click on the page first (browser rule); the context is made then.
  useEffect(() => {
    const timer = setTimeout(() => {
      setMuted(read(MUTED) === "1");
      setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
      if (!read(SEEN)) write(SEEN, new Date().toISOString());
    }, 0);
    const unlock = () => {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!audio.current && Ctx) audio.current = new Ctx();
        void audio.current?.resume();
      } catch {
        // no audio on this device
      }
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const check = useCallback(async () => {
    const db = getSupabaseBrowserClient();
    if (!db || busy.current) return;
    busy.current = true;
    try {
      const seen = read(SEEN) ?? new Date().toISOString();
      const [orders, custom] = await Promise.all([
        wantOrders
          ? db.from("orders").select("id, customer_name, total_amount, confirmation_status, created_at").gt("created_at", seen).order("created_at", { ascending: false }).limit(20)
          : Promise.resolve({ data: [] as Record<string, unknown>[] }),
        wantCustom
          ? db.from("custom_orders").select("id, order_number, customer_name, created_at").gt("created_at", seen).order("created_at", { ascending: false }).limit(20)
          : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      ]);
      const list: Alert[] = [
        ...((orders.data ?? []) as { id: string; customer_name: string; total_amount: number; confirmation_status: string; created_at: string }[]).map((o) => ({
          key: `o-${o.id}`,
          kind: "order" as const,
          label: o.id,
          name: o.customer_name,
          total: Number(o.total_amount),
          awaitingPay: o.confirmation_status === "awaiting_payment",
          at: o.created_at,
          href: `${ONLINE}/orders/${encodeURIComponent(o.id)}`,
        })),
        ...((custom.data ?? []) as { id: string; order_number: string; customer_name: string; created_at: string }[]).map((o) => ({
          key: `c-${o.id}`,
          kind: "custom" as const,
          label: o.order_number,
          name: o.customer_name,
          total: null,
          awaitingPay: false,
          at: o.created_at,
          href: `${ONLINE}/custom-orders`,
        })),
      ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      setAlerts(list);

      // Ring once per new order, across all open admin tabs.
      // Compared as times: the database and the browser write ISO dates differently.
      const rung = Date.parse(read(RUNG) ?? seen);
      const fresh = list.filter((a) => Date.parse(a.at) > rung);
      if (!fresh.length) return;
      write(RUNG, fresh[0].at);
      const first = fresh[0];
      const title = first.kind === "order" ? t("admin.orders.newOrder", { id: first.label }) : t("admin.orders.newCustom", { id: first.label });
      const body = [first.name, first.total !== null ? `৳${first.total}` : "", fresh.length > 1 ? `+${fresh.length - 1}` : ""].filter(Boolean).join(" · ");
      if (read(MUTED) !== "1") chime(audio.current);
      toast(`${title} — ${body}`, "info");
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        try {
          const n = new Notification(title, { body, tag: first.key, icon: "/icon-192.png" });
          n.onclick = () => {
            window.focus();
            router.push(first.href);
            n.close();
          };
        } catch {
          // Android Chrome only shows pop-ups through a service worker; the bell still counts.
        }
      }
    } finally {
      busy.current = false;
    }
  }, [wantOrders, wantCustom, t, toast, router]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await check();
      timer = setTimeout(loop, document.visibilityState === "visible" ? FAST : SLOW);
    };
    timer = setTimeout(loop, 1500);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void loop();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, check]);

  if (!enabled) return null;

  const markSeen = () => {
    write(SEEN, new Date().toISOString());
    setAlerts([]);
  };
  const toggleMute = () => {
    write(MUTED, muted ? "0" : "1");
    setMuted(!muted);
    if (muted) chime(audio.current);
  };
  const askPermission = async () => {
    if (typeof Notification === "undefined") return;
    setPermission(await Notification.requestPermission());
  };

  const n = alerts.length;
  const btn =
    tone === "dark"
      ? "relative h-9 w-9 inline-flex items-center justify-center rounded-lg text-rail-text hover:bg-white/10"
      : "relative h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border-light bg-surface-card text-on-surface-variant hover:bg-surface-subtle";

  return (
    <Dropdown
      align="right"
      panelClassName="w-80 max-w-[calc(100vw-1rem)]"
      label={t("admin.orders.bell")}
      trigger={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-expanded={open} aria-label={`${t("admin.orders.bell")}${n ? ` (${n})` : ""}`} title={t("admin.orders.bell")} className={btn}>
          {n ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
          {n > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-badge-discount text-white text-[10px] font-bold leading-[18px] text-center tabular-nums">{n > 19 ? "20+" : n}</span>
          )}
        </button>
      )}
    >
      {(close) => (
        <div className="text-sm">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border-light">
            <p className="font-semibold text-on-surface">{t("admin.orders.bell")}</p>
            <button type="button" onClick={toggleMute} className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-on-surface" aria-pressed={!muted}>
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              {t("admin.orders.sound")}
            </button>
          </div>
          {n === 0 ? (
            <p className="px-3 py-4 text-xs text-text-muted">{t("admin.orders.none")}</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto divide-y divide-border-light">
              {alerts.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} onClick={close} className="flex items-start gap-2.5 px-3 py-2 hover:bg-surface-subtle">
                    {a.kind === "order" ? <ShoppingCart className="w-4 h-4 mt-0.5 text-gold-ink shrink-0" /> : <Shirt className="w-4 h-4 mt-0.5 text-gold-ink shrink-0" />}
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-on-surface truncate">
                        {a.kind === "order" ? t("admin.orders.newOrder", { id: a.label }) : t("admin.orders.newCustom", { id: a.label })}
                      </span>
                      <span className="block text-xs text-text-muted truncate">
                        {a.name}
                        {a.total !== null && ` · ৳${a.total}`}
                        {a.awaitingPay && ` · ${t("admin.orders.awaitingPay")}`}
                      </span>
                      <span className="block text-[11px] text-text-muted">{dateTime(a.at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {permission === "default" && (
            <div className="px-3 py-2 border-t border-border-light">
              <button type="button" onClick={() => void askPermission()} className="w-full rounded-lg bg-accent-gold px-3 py-1.5 text-xs font-bold text-rail hover:brightness-105">
                {t("admin.orders.alertsOn")}
              </button>
              <p className="mt-1 text-[11px] text-text-muted">{t("admin.orders.alertsOnHint")}</p>
            </div>
          )}
          {permission === "denied" && <p className="px-3 py-2 border-t border-border-light text-[11px] text-text-muted">{t("admin.orders.alertsBlocked")}</p>}
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-border-light">
            {wantOrders ? (
              <Link href={`${ONLINE}/orders`} onClick={close} className="text-xs font-semibold text-primary hover:underline">
                {t("admin.orders.seeAll")}
              </Link>
            ) : (
              <span />
            )}
            {n > 0 && (
              <button
                type="button"
                onClick={() => {
                  markSeen();
                  close();
                }}
                className="text-xs font-semibold text-text-muted hover:text-on-surface"
              >
                {t("admin.orders.seenAll")}
              </button>
            )}
          </div>
        </div>
      )}
    </Dropdown>
  );
}
