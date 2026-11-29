"use client";

import { useState } from "react";
import { Coins } from "lucide-react";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n";
import { btnPrimary, card, dateTime, field } from "@/components/admin/pos/api";
import type { LoyaltyRules } from "@/lib/loyalty";

export interface PointMove {
  id: string;
  points: number;
  balance_after: number;
  kind: string;
  source: string;
  source_id: string | null;
  note: string | null;
  created_at: string;
}

/**
 * A customer's loyalty points on the customer page: balance, every move, and
 * a manual change with a reason (`loyalty_adjust`).
 */
export function PointsCard({
  balance,
  rules,
  moves,
  canEdit,
  onAdjust,
}: {
  balance: number;
  rules: LoyaltyRules | null;
  moves: PointMove[];
  canEdit: boolean;
  onAdjust: (points: number, note: string) => Promise<boolean>;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [points, setPoints] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  if (!rules?.enabled) return <p className={`${card} p-3 text-sm text-text-muted`}>{t("shop.points.off")}</p>;

  async function save() {
    setBusy(true);
    const ok = await onAdjust(Math.trunc(Number(points) || 0), note.trim());
    setBusy(false);
    if (ok) {
      setOpen(false);
      setPoints("");
      setNote("");
    }
  }

  return (
    <div className={`${card} p-3 flex flex-col gap-2`}>
      <div className="flex items-center gap-2">
        <Coins className="w-4 h-4 text-accent-gold" />
        <h4 className="text-sm font-semibold">{t("shop.points.title")}</h4>
        <strong className="ml-auto text-lg tabular-nums">{t("shop.points.balance", { points: balance })}</strong>
      </div>
      <p className="text-xs text-text-muted">{t("shop.points.rules", { per: rules.points_per_100, min: rules.min_redeem, percent: rules.max_redeem_percent })}</p>

      {canEdit &&
        (open ? (
          <div className="flex flex-col gap-2 border-t border-border-light pt-2">
            <input type="number" value={points} onChange={(e) => setPoints(e.target.value)} placeholder={t("shop.points.adjustPoints")} className={field} />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("shop.points.adjustReason")} className={field} maxLength={300} />
            <button type="button" className={btnPrimary} disabled={busy || !Number(points) || !note.trim()} onClick={() => void save()}>
              {t("shop.points.adjustSave")}
            </button>
          </div>
        ) : (
          <button type="button" className="self-start text-xs font-semibold text-primary underline" onClick={() => setOpen(true)}>
            {t("shop.points.adjust")}
          </button>
        ))}

      {moves.length === 0 ? (
        <p className="text-xs text-text-muted">{t("shop.points.noMoves")}</p>
      ) : (
        <ul className="divide-y divide-border-light max-h-64 overflow-y-auto">
          {moves.map((m) => (
            <li key={m.id} className="py-1.5 flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t(`buy.points.kind_${m.kind}` as MessageKey)}</span>
                <span className="block text-xs text-text-muted truncate">
                  {[m.note, dateTime(m.created_at)].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className={`font-bold tabular-nums ${m.points > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-badge-discount"}`}>{m.points > 0 ? `+${m.points}` : m.points}</span>
              <span className="w-12 text-right text-xs text-text-muted tabular-nums">{m.balance_after}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
