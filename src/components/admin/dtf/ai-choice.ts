import type { MessageKey } from "@/i18n";
import { RedrawError } from "@/lib/dtf/client";
import type { ImageAiInfo, ModelChoice } from "@/lib/ai/image-models";

/** The model in use and how to change it; shared by both tabs of the print-file maker. */
export interface AiChoice {
  /** null while loading. */
  info: ImageAiInfo | null;
  /** The model that will draw; undefined = no AI can be used now. */
  model: ModelChoice | undefined;
  pick: (id: string) => void;
  /** Numbers left today change after every drawing. */
  reload: () => void;
  setInfo: (info: ImageAiInfo) => void;
}

/** The person's pick, else the shop's default, else any model that works. */
export function modelInUse(info: ImageAiInfo | null, picked: string): ModelChoice | undefined {
  const ready = info?.models.filter((m) => m.ready) ?? [];
  return ready.find((m) => m.id === picked) ?? ready.find((m) => m.id === info?.settings.model) ?? ready[0];
}

/** Trying the next piece would fail the same way. */
export const stopsAll = (err: unknown) => err instanceof RedrawError && [402, 424, 429, 503].includes(err.status);

/** The line to show when a drawing did not come. */
export function drawError(err: unknown): MessageKey {
  if (err instanceof TypeError) return "admin.dtf.errAi"; // fetch failed: no connection
  if (!(err instanceof RedrawError)) return "admin.dtf.errFile";
  switch (err.status) {
    case 0: return "admin.dtf.errFile";
    case 402: return "admin.dtf.errBudget";
    case 422: return "admin.dtf.errRefused";
    case 424: return "admin.dtf.errAccount";
    case 429: return "admin.dtf.errLimit";
    case 451: return "admin.dtf.errFlagged";
    case 503: return "admin.dtf.errOff";
    default: return "admin.dtf.errAi";
  }
}
