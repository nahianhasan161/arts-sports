"use client";

import { useRouter } from "next/navigation";
import { PackagePlus, ScanBarcode } from "lucide-react";
import { useAdminAccess } from "@/components/admin/access";
import { BUY, REGISTER } from "@/components/admin/nav";
import { useConfirm } from "@/components/ui/confirm";
import { useT } from "@/i18n/client";

/**
 * Sell | Buy switch shown in the header of the register and the purchase
 * screen. Only drawn when the person may open both. The screens keep their
 * bill in memory, so leaving with lines on it asks first.
 */
export function ModeSwitch({ current, unsaved }: { current: "sell" | "buy"; unsaved: boolean }) {
  const { offlineItems } = useAdminAccess();
  const router = useRouter();
  const confirm = useConfirm();
  const { t } = useT();
  const canSell = offlineItems.some((i) => i.href === REGISTER);
  const canBuy = offlineItems.some((i) => i.href === BUY);
  if (!canSell || !canBuy) return null;

  async function go(to: "sell" | "buy") {
    if (to === current) return;
    if (unsaved && !(await confirm({ title: t("shop.modeSwitch.leaveAsk"), description: t("shop.modeSwitch.leaveHint"), confirmText: t("shop.modeSwitch.leave"), danger: true }))) return;
    router.push(to === "sell" ? REGISTER : BUY);
  }

  const items = [
    { id: "sell" as const, icon: ScanBarcode, label: t("shop.modeSwitch.sell") },
    { id: "buy" as const, icon: PackagePlus, label: t("shop.modeSwitch.buy") },
  ];
  return (
    <div role="tablist" aria-label={t("shop.modeSwitch.label")} className="flex rounded-md border border-border-light overflow-hidden text-sm font-semibold flex-shrink-0">
      {items.map(({ id, icon: Icon, label }, i) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={current === id}
          onClick={() => void go(id)}
          title={label}
          className={`h-10 px-2.5 sm:px-3 flex items-center gap-1.5 ${i ? "border-l border-border-light" : ""} ${current === id ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-subtle"}`}
        >
          <Icon className="w-4 h-4" />
          <span className="hidden lg:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
