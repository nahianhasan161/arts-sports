import { NextResponse } from "next/server";
import { handleAdminError, requireAdmin } from "@/lib/admin/auth";
import { aiProvider, aiProviderLabel } from "@/lib/ai/json";
import { cloudflareAiConfig } from "@/lib/ai/cloudflare";
import { AI_FREE_NEURONS, hasKnownRate, readAiLedger, utcDay, type AiDay } from "@/lib/ai/usage";
import { FREE_LIMITS, getCloudflareUsage } from "@/lib/admin/cloudflare-usage";

/**
 * GET -> free-plan limits and how much is used, for /admin/online/usage.
 *   ai: our own count of Workers AI calls (exact for this site), per UTC day
 *   cloudflare: live account numbers from Cloudflare analytics (needs the token's Account Analytics: Read)
 * Admins only.
 */
export const dynamic = "force-dynamic";

const EMPTY: AiDay = { calls: 0, failed: 0, neurons: 0, input: 0, output: 0, by: {} };

export async function GET() {
  try {
    await requireAdmin();
    const now = new Date();
    const cf = cloudflareAiConfig();
    const [ledger, cloudflare] = await Promise.all([readAiLedger(), getCloudflareUsage(now)]);

    const days: { date: string; neurons: number; calls: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const date = utcDay(new Date(now.getTime() - i * 86_400_000));
      const d = ledger.days[date];
      days.push({ date, neurons: d?.neurons ?? 0, calls: d?.calls ?? 0 });
    }
    const monthKey = utcDay(now).slice(0, 7);
    const month = Object.entries(ledger.days)
      .filter(([k]) => k.startsWith(monthKey))
      .reduce((acc, [, d]) => ({ neurons: acc.neurons + d.neurons, calls: acc.calls + d.calls }), { neurons: 0, calls: 0 });
    const nextReset = new Date(`${utcDay(new Date(now.getTime() + 86_400_000))}T00:00:00Z`);

    return NextResponse.json({
      now: now.toISOString(),
      ai: {
        provider: aiProvider(),
        providerLabel: aiProviderLabel(),
        cloudflareConfigured: cf.configured,
        model: cf.model,
        knownRate: hasKnownRate(cf.model),
        freeNeurons: AI_FREE_NEURONS,
        dailyLimit: cf.dailyLimit,
        today: ledger.days[utcDay(now)] ?? EMPTY,
        days,
        month,
        nextReset: nextReset.toISOString(),
      },
      limits: FREE_LIMITS,
      cloudflare,
    });
  } catch (error) {
    return handleAdminError(error);
  }
}
