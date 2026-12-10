"use client";

import Link from "next/link";
import { LayoutDashboard, ShoppingBag } from "lucide-react";
import { useT } from "@/i18n/client";
import { useAdminAccess } from "@/components/admin/access";
import { OFFLINE_MENUS, ONLINE, OFFLINE_HOME, type NavId, type NavItem } from "@/components/admin/nav";

/**
 * The shop app's first page (Odoo style): one tile per page this person may
 * open, in menu order. The numbers live on the dashboard (/admin/offline/dashboard).
 */

// Two-tone icons: stroke colour + a soft fill of the same hue.
const TONE: Partial<Record<NavId | "online", string>> = {
  storeHome: "text-indigo-500 fill-indigo-200 dark:fill-indigo-500/25",
  pos: "text-amber-500 fill-amber-200 dark:fill-amber-500/25",
  shopOrders: "text-sky-500 fill-sky-200 dark:fill-sky-500/25",
  cash: "text-emerald-600 fill-emerald-200 dark:text-emerald-400 dark:fill-emerald-500/25",
  customers: "text-rose-500 fill-rose-200 dark:fill-rose-500/25",
  shopCustom: "text-orange-500 fill-orange-200 dark:fill-orange-500/25",
  products: "text-violet-500 fill-violet-200 dark:fill-violet-500/25",
  inventory: "text-teal-500 fill-teal-200 dark:fill-teal-500/25",
  purchases: "text-lime-600 fill-lime-200 dark:text-lime-400 dark:fill-lime-500/25",
  trace: "text-cyan-600 fill-cyan-200 dark:text-cyan-400 dark:fill-cyan-500/25",
  suppliers: "text-fuchsia-500 fill-fuchsia-200 dark:fill-fuchsia-500/25",
  customDesigns: "text-pink-500 fill-pink-200 dark:fill-pink-500/25",
  dtf: "text-sky-600 fill-sky-200 dark:text-sky-400 dark:fill-sky-500/25",
  fabricStock: "text-blue-500 fill-blue-200 dark:fill-blue-500/25",
  accessoryStock: "text-yellow-500 fill-yellow-200 dark:fill-yellow-500/25",
  production: "text-red-500 fill-red-200 dark:fill-red-500/25",
  reports: "text-purple-500 fill-purple-200 dark:fill-purple-500/25",
  branches: "text-green-600 fill-green-200 dark:text-green-400 dark:fill-green-500/25",
  receiptSettings: "text-slate-500 fill-slate-200 dark:text-slate-300 dark:fill-slate-500/25",
  shopHelp: "text-orange-400 fill-orange-100 dark:fill-orange-400/25",
  online: "text-accent-gold fill-accent-gold/25",
};
const FALLBACK = "text-on-surface-variant fill-surface-subtle";

interface Tile {
  key: string;
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tone: string;
}

export default function ShopApps() {
  const { t } = useT();
  const { offlineItems, hasOnline } = useAdminAccess();
  const byId = new Map(offlineItems.map((i) => [i.id, i]));

  const tile = (item: NavItem, label = t(`admin.nav.${item.id}.name`), icon: Tile["icon"] = item.icon): Tile => ({
    key: item.id,
    href: item.href,
    label,
    icon,
    tone: TONE[item.id] ?? FALLBACK,
  });

  const tiles: Tile[] = [];
  const home = byId.get(OFFLINE_HOME);
  if (home) tiles.push(tile(home, t("admin.nav.dashboard.name"), LayoutDashboard));
  const seen = new Set<NavId>([OFFLINE_HOME]);
  for (const menu of OFFLINE_MENUS) {
    for (const section of menu.sections) {
      for (const id of section.items) {
        const item = byId.get(id);
        if (!item || seen.has(id)) continue;
        seen.add(id);
        tiles.push(tile(item));
      }
    }
  }
  if (hasOnline) tiles.push({ key: "online", href: ONLINE, label: t("admin.shell.online"), icon: ShoppingBag, tone: TONE.online! });

  return (
    <nav aria-label={t("admin.nav.shopApps.name")} className="mx-auto max-w-5xl py-6 sm:py-12">
      <ul className="grid grid-cols-3 min-[480px]:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-x-3 gap-y-7 sm:gap-y-9">
        {tiles.map((a) => (
          <li key={a.key} className="flex justify-center">
            <Link href={a.href} className="group flex w-full max-w-[7.5rem] flex-col items-center gap-2 rounded-xl p-1 text-center outline-none focus-visible:ring-2 focus-visible:ring-accent-gold">
              <span className="flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-2xl border border-border-light bg-surface-card shadow-sm transition duration-150 group-hover:-translate-y-0.5 group-hover:shadow-md group-active:scale-95">
                <a.icon className={`h-8 w-8 sm:h-9 sm:w-9 ${a.tone}`} strokeWidth={1.75} />
              </span>
              <span className="text-[13px] sm:text-sm font-semibold leading-tight text-on-surface line-clamp-2">{a.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
