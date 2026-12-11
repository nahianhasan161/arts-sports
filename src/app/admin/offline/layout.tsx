"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, ChevronDown, LogOut, Menu as MenuIcon, ScanBarcode, Search, ShoppingBag, Store, X } from "lucide-react";
import { useT } from "@/i18n/client";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { LanguageToggle, ThemeToggle } from "@/components/layout/Preferences";
import { BUY, OFFLINE, OFFLINE_HOME, OFFLINE_MENUS, ONLINE, REGISTER, type GroupId, type NavItem } from "@/components/admin/nav";
import { useAdminAccess, useCurrentItem } from "@/components/admin/access";
import { ControlPanelProvider, DefaultBar } from "@/components/admin/shell/ControlPanel";
import { Dropdown, MenuList } from "@/components/admin/shell/Menu";
import { CommandPalette, useCommandPaletteKey } from "@/components/admin/shell/CommandPalette";
import { api } from "@/components/admin/pos/api";
import { OrderBell } from "@/components/admin/orders/OrderBell";

/** Same width rule for the control panel and the page, so their edges line up. */
const CONTAINER = "mx-auto w-full max-w-[1600px] px-4 sm:px-6";

interface BuiltMenu {
  id: GroupId;
  sections: { title?: GroupId; items: NavItem[] }[];
  items: NavItem[];
}

/**
 * The shop app (Odoo-style shell): a dark top bar with Dashboard + four menus, the
 * "start selling" button and the account menu; under it one control-panel row that
 * each page fills with <PageBar> (title, ⋮, search, dates); then the page.
 * The register and the receipts (everything under /admin/offline/pos) take the whole screen.
 */
export default function OfflineLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { t } = useT();
  const { offlineItems, onlineItems, hasOnline, userName, signOut } = useAdminAccess();
  const { item: currentItem, redirecting } = useCurrentItem("offline", pathname);
  const [slotEl, setSlotEl] = useState<HTMLDivElement | null>(null);
  const [claims, setClaims] = useState(0);
  const [palette, setPalette] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("admin-workspace", "offline");
    } catch {
      // ignore
    }
  }, []);

  const claim = useCallback((on: boolean) => setClaims((n) => n + (on ? 1 : -1)), []);
  const openPalette = useCallback(() => setPalette(true), []);
  useCommandPaletteKey(openPalette);

  const byId = useMemo(() => new Map(offlineItems.map((i) => [i.id, i])), [offlineItems]);
  const home = byId.get(OFFLINE_HOME);
  const register = byId.get("pos");
  const menus = useMemo<BuiltMenu[]>(
    () =>
      OFFLINE_MENUS.map((m) => {
        const sections = m.sections.map((s) => ({ title: s.title, items: s.items.map((id) => byId.get(id)).filter((i): i is NavItem => Boolean(i)) })).filter((s) => s.items.length);
        return { id: m.id, sections, items: sections.flatMap((s) => s.items) };
      }).filter((m) => m.items.length),
    [byId],
  );

  const slot = useMemo(
    () => ({ el: slotEl, title: currentItem ? t(`admin.nav.${currentItem.id}.name`) : t("admin.shell.store"), desc: currentItem ? t(`admin.nav.${currentItem.id}.desc`) : undefined, claim }),
    [slotEl, currentItem, t, claim],
  );

  if (redirecting) return <PageSkeleton label={t("admin.shell.loading")} className="h-screen" />;
  if (pathname === REGISTER || pathname === BUY) return <>{children}</>;
  // Receipts: a plain page, ready to print.
  if (pathname.startsWith(`${REGISTER}/`)) return <div className="min-h-screen bg-surface p-4 print:p-0 print:bg-white">{children}</div>;

  const activeHref = currentItem?.href;
  // The app grid (first page) has no control panel and a dotted background, like Odoo's home.
  const isApps = pathname === OFFLINE;
  return (
    <ControlPanelProvider value={slot}>
      <div className="flex h-screen flex-col bg-surface overflow-hidden print:block print:h-auto print:overflow-visible print:bg-white">
        <header className="print:hidden bg-rail text-rail-text flex-shrink-0">
          <div className="h-12 px-2 sm:px-4 flex items-center gap-1.5">
            <button type="button" onClick={() => setDrawer(true)} className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-white/10" aria-label={t("admin.shell.openMenu")}>
              <MenuIcon className="w-5 h-5" />
            </button>
            <Link href={OFFLINE} className="flex items-center gap-2 flex-shrink-0 pr-2">
              <span className="w-8 h-8 rounded-lg bg-accent-gold text-rail flex items-center justify-center">
                <Store className="w-[18px] h-[18px]" />
              </span>
              <span className="hidden sm:block font-semibold text-white whitespace-nowrap">{t("admin.shell.title")}</span>
            </Link>

            <nav className="hidden lg:flex items-center gap-0.5 min-w-0">
              {home && (
                <Link href={home.href} aria-current={activeHref === home.href ? "page" : undefined} className={barLink(activeHref === home.href)}>
                  {t("admin.nav.dashboard.name")}
                </Link>
              )}
              {menus.map((m) =>
                m.items.length === 1 ? (
                  <Link key={m.id} href={m.items[0].href} aria-current={activeHref === m.items[0].href ? "page" : undefined} className={barLink(activeHref === m.items[0].href)}>
                    {t(`admin.groups.${m.id}`)}
                  </Link>
                ) : (
                  <BarMenu key={m.id} menu={m} activeHref={activeHref} />
                ),
              )}
            </nav>

            <div className="ml-auto flex items-center gap-1.5">
              <button type="button" onClick={openPalette} className="hidden md:inline-flex items-center gap-2 h-8 pl-2.5 pr-1.5 rounded-lg bg-white/5 text-xs text-rail-text/80 hover:bg-white/10" title={t("admin.palette.title")}>
                <Search className="w-3.5 h-3.5" />
                <span className="hidden 2xl:inline">{t("admin.palette.button")}</span>
                <kbd className="text-[10px] font-semibold rounded border border-white/15 px-1">Ctrl K</kbd>
              </button>
              <button type="button" onClick={openPalette} className="md:hidden h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-white/10" aria-label={t("admin.palette.title")}>
                <Search className="w-4 h-4" />
              </button>
              {register && (
                <Link href={register.href} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-accent-gold text-rail text-sm font-bold hover:brightness-105 whitespace-nowrap">
                  <ScanBarcode className="w-4 h-4" />
                  <span className="hidden sm:inline">{t("admin.shell.startSelling")}</span>
                </Link>
              )}
              <OrderBell tone="dark" />
              <span className="hidden sm:contents">
                <LanguageToggle tone="dark" />
                <ThemeToggle tone="dark" />
              </span>
              <AccountMenu userName={userName} hasOnline={hasOnline} signOut={signOut} />
            </div>
          </div>
        </header>

        {/* Control panel: the page's <PageBar> is portalled here. */}
        <div className={`print:hidden flex-shrink-0 bg-surface-card border-b border-border-light ${isApps ? "hidden" : ""}`}>
          <div className={CONTAINER}>
            <div ref={setSlotEl} />
            {claims === 0 && <DefaultBar title={slot.title} desc={slot.desc} />}
          </div>
        </div>

        <StaleDrawerBanner show={byId.has("cash")} onCashPage={pathname === `${OFFLINE}/cash`} />

        <main className={`flex-1 overflow-y-auto print:overflow-visible ${isApps ? "bg-[radial-gradient(rgb(var(--c-text-muted)/0.22)_1px,transparent_1px)] [background-size:18px_18px]" : ""}`}>
          <div className={`${CONTAINER} py-4 sm:py-5 print:p-0 print:max-w-none`}>{children}</div>
        </main>

        <CommandPalette open={palette} onClose={() => setPalette(false)} items={offlineItems} onlineItems={hasOnline ? onlineItems : []} />
        {drawer && <MobileDrawer menus={menus} home={home} activeHref={activeHref} onClose={() => setDrawer(false)} />}
      </div>
    </ControlPanelProvider>
  );
}

function barLink(active: boolean) {
  return `px-3 h-8 inline-flex items-center rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${active ? "bg-white/10 text-white" : "text-rail-text/80 hover:bg-rail-hover hover:text-white"}`;
}

/** A top-bar menu: sections with small headings, like Odoo's. */
function BarMenu({ menu, activeHref }: { menu: BuiltMenu; activeHref?: string }) {
  const { t } = useT();
  const active = menu.items.some((i) => i.href === activeHref);
  return (
    <Dropdown
      panelClassName="min-w-[15rem] p-1"
      trigger={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-expanded={open} className={`${barLink(active)} gap-1 ${open ? "ring-1 ring-white/25" : ""}`}>
          {t(`admin.groups.${menu.id}`)}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    >
      {(close) => <MenuSections menu={menu} activeHref={activeHref} onPick={close} />}
    </Dropdown>
  );
}

function MenuSections({ menu, activeHref, onPick }: { menu: BuiltMenu; activeHref?: string; onPick: () => void }) {
  const { t } = useT();
  return (
    <>
      {menu.sections.map((s, i) => (
        <div key={i} className={i ? "mt-1 pt-1 border-t border-border-light" : ""}>
          {s.title && <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">{t(`admin.groups.${s.title}`)}</p>}
          {s.items.map((item) => {
            const on = item.href === activeHref;
            return (
              <Link key={item.id} href={item.href} onClick={onPick} aria-current={on ? "page" : undefined} className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm ${s.title ? "pl-5" : ""} ${on ? "bg-accent-gold/15 text-on-surface font-semibold" : "text-on-surface hover:bg-surface-subtle"}`}>
                <item.icon className="w-4 h-4 text-text-muted" />
                {t(`admin.nav.${item.id}.name`)}
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

function AccountMenu({ userName, hasOnline, signOut }: { userName: string; hasOnline: boolean; signOut: () => Promise<void> }) {
  const { t } = useT();
  return (
    <Dropdown
      align="right"
      panelClassName="w-60"
      trigger={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-expanded={open} aria-label={t("admin.shell.account")} title={userName || t("admin.shell.account")} className="h-9 w-9 inline-flex items-center justify-center rounded-full hover:bg-white/10">
          <span className="w-7 h-7 rounded-full bg-accent-gold/20 text-accent-gold flex items-center justify-center text-sm font-bold uppercase">{(userName || "?").slice(0, 1)}</span>
        </button>
      )}
    >
      {(close) => (
        <>
          {userName && (
            <div className="px-4 pt-3 pb-2 border-b border-border-light">
              <p className="text-sm font-semibold text-on-surface truncate">{userName}</p>
              <p className="text-xs text-text-muted">{t("admin.shell.store")}</p>
            </div>
          )}
          <div className="sm:hidden flex items-center gap-2 px-3 pt-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
          <MenuList
            onPick={close}
            items={[
              ...(hasOnline ? [{ label: t("admin.shell.online"), icon: ShoppingBag, href: ONLINE }] : []),
              { label: t("admin.shell.viewSite"), icon: Store, href: "/", external: true },
              { divider: true as const },
              { label: t("admin.shell.signOut"), icon: LogOut, onClick: () => void signOut(), danger: true },
            ]}
          />
        </>
      )}
    </Dropdown>
  );
}

/** Phones and tablets: the menus as a side drawer. */
function MobileDrawer({ menus, home, activeHref, onClose }: { menus: BuiltMenu[]; home?: NavItem; activeHref?: string; onClose: () => void }) {
  const { t } = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] bg-black/40 lg:hidden" onClick={onClose}>
      <div className="h-full w-[18rem] max-w-[85vw] bg-surface-card shadow-2xl overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="h-12 px-3 flex items-center justify-between bg-rail text-white">
          <span className="font-semibold">{t("admin.shell.title")}</span>
          <button type="button" onClick={onClose} className="h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-white/10" aria-label={t("shop.common.close")}>
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-2">
          {home && (
            <Link href={home.href} onClick={onClose} className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-semibold ${activeHref === home.href ? "bg-accent-gold/15" : "hover:bg-surface-subtle"}`}>
              <home.icon className="w-4 h-4 text-text-muted" />
              {t("admin.nav.dashboard.name")}
            </Link>
          )}
          {menus.map((m) => (
            <div key={m.id} className="mt-3">
              <p className="px-3 pb-1 text-xs font-bold text-on-surface">{t(`admin.groups.${m.id}`)}</p>
              <MenuSections menu={m} activeHref={activeHref} onPick={onClose} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const DAY = 86_400_000;
const DHAKA = 6 * 3_600_000;

/**
 * The cashier's drawer has been open since an earlier day: an amber band with a
 * link to close it (Odoo's "To close"). A drawer opened today says nothing.
 */
function StaleDrawerBanner({ show, onCashPage }: { show: boolean; onCashPage: boolean }) {
  const { t, locale } = useT();
  const [stale, setStale] = useState<{ openedAt: string; days: number } | null>(null);
  useEffect(() => {
    if (!show) return;
    let alive = true;
    void api<{ session: { opened_at: string } | null }>("/api/admin/pos/session?lite=1").then((res) => {
      if (!alive || !res.ok) return;
      const openedAt = res.data.session?.opened_at;
      const dayOf = (ms: number) => Math.floor((ms + DHAKA) / DAY);
      const days = openedAt ? dayOf(Date.now()) - dayOf(Date.parse(openedAt)) : 0;
      setStale(openedAt && days >= 1 ? { openedAt, days } : null);
    });
    return () => {
      alive = false;
    };
  }, [show, onCashPage]);
  if (!stale) return null;
  const { openedAt, days } = stale;
  const date = new Date(openedAt).toLocaleDateString(locale === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dhaka" });
  return (
    <div role="alert" className="print:hidden flex-shrink-0 bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200 border-b border-amber-300/60 dark:border-amber-500/30">
      <div className={`${CONTAINER} py-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm`}>
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>{t("admin.shell.staleDrawer", { days, date })}</span>
        {!onCashPage && (
          <Link href={`${OFFLINE}/cash`} className="font-bold underline underline-offset-2 hover:no-underline">
            {t("admin.shell.closeDrawer")}
          </Link>
        )}
      </div>
    </div>
  );
}
