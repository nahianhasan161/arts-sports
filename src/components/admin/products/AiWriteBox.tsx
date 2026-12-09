"use client";

import { Loader2, Sparkles } from "lucide-react";

/**
 * "Write with AI" box on the product form's Description and Specs tabs.
 * Staff may type notes for the AI (facts, features, how to write it); the
 * same note is shared by both tabs. The AI also looks at the main photo (as
 * last saved) and the product details. Answers go into the form, unsaved.
 */
export type AiWriteWhat = "description" | "specs" | "both";

export function AiWriteBox({
  tab,
  note,
  onNoteChange,
  onWrite,
  busy,
  error,
  disabled,
  saved,
}: {
  tab: "description" | "specs";
  note: string;
  onNoteChange: (note: string) => void;
  onWrite: (what: AiWriteWhat) => void;
  /** What is being written now, or null. */
  busy: AiWriteWhat | null;
  error: string;
  disabled?: boolean;
  /** False for a product not saved yet: the AI needs a saved product. */
  saved: boolean;
}) {
  const off = disabled || busy !== null || !saved;
  const main: AiWriteWhat = tab;
  const button = (what: AiWriteWhat, label: string, primary: boolean) => (
    <button
      type="button"
      disabled={off}
      onClick={() => onWrite(what)}
      className={
        primary
          ? "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          : "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border-light text-xs font-semibold text-on-surface hover:bg-surface-container disabled:opacity-50"
      }
    >
      {busy === what ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
      {label}
    </button>
  );

  return (
    <div className="rounded-xl border border-border-light bg-surface-subtle p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        Write with AI
      </div>
      <textarea
        value={note}
        onChange={(e) => onNoteChange(e.target.value)}
        rows={3}
        maxLength={2000}
        disabled={disabled || busy !== null}
        aria-label="Notes for the AI"
        placeholder={
          "Tell the AI about the product (optional). E.g. 180 GSM mesh fabric, sublimation print, breathable, sizes S–XXL. " +
          "Or how to write it: short, sporty, mention the team. Bangla or English is fine."
        }
        className="w-full rounded-lg border border-border-light bg-surface-card px-3 py-2 text-sm text-on-surface placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/30"
      />
      <div className="flex flex-wrap items-center gap-2">
        {button(main, main === "description" ? "Write description" : "Write specs", true)}
        {button("both", "Description + specs", false)}
        <span className="text-[11px] text-text-muted">
          {saved
            ? "Uses your notes, the main photo (as last saved) and the product details. Check the text before saving."
            : "Save the product once first; then the AI can look at its photo."}
        </span>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
