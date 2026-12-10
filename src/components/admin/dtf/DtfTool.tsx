"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Shirt } from "lucide-react";
import { useT } from "@/i18n/client";
import { api } from "@/components/admin/pos/api";
import type { ImageAiInfo } from "@/lib/ai/image-models";
import { CreditBar } from "./CreditBar";
import { modelInUse, type AiChoice } from "./ai-choice";
import DtfStudio, { type StudioHandle } from "./DtfStudio";
import JerseyStudio from "./JerseyStudio";

/** Print-ready files: a whole jersey in pieces, or one print / logo. Both stay open, so work is not lost when changing tabs. */
export default function DtfTool() {
  const { t } = useT();
  const studio = useRef<StudioHandle>(null);
  const [tab, setTab] = useState<"jersey" | "print">("jersey");
  const [info, setInfo] = useState<ImageAiInfo | null>(null);
  const [picked, setPicked] = useState("");

  const reload = useCallback(() => void api<ImageAiInfo>("/api/admin/dtf/models").then((r) => r.ok && setInfo(r.data)), []);
  useEffect(reload, [reload]);

  const ai: AiChoice = {
    info,
    model: modelInUse(info, picked),
    pick: setPicked,
    reload,
    // A new default replaces this person's pick, so the change shows at once.
    setInfo: (next) => {
      if (next.settings.model !== info?.settings.model) setPicked("");
      setInfo(next);
    },
  };

  return (
    <div className="space-y-4">
      <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-light bg-surface-card p-1" role="tablist">
        {([["jersey", Shirt, "admin.dtf.tabJersey"], ["print", ImageIcon, "admin.dtf.tabPrint"]] as const).map(([id, Icon, text]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-semibold transition-colors ${tab === id ? "bg-primary text-white" : "text-on-surface hover:bg-surface-subtle"}`}
          >
            <Icon className="h-4 w-4" />
            {t(text)}
          </button>
        ))}
      </div>
      <CreditBar info={info} />
      <div hidden={tab !== "jersey"}>
        <JerseyStudio
          ai={ai}
          active={tab === "jersey"}
          onPrint={(file, area, notes) => {
            studio.current?.open(file, area, notes);
            setTab("print");
          }}
        />
      </div>
      <div hidden={tab !== "print"}>
        <DtfStudio ai={ai} active={tab === "print"} ref={studio} />
      </div>
    </div>
  );
}
