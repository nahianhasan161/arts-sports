"use client";

import { useState } from "react";
import { Check, Copy, Download, Loader2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { useStoreContact } from "@/components/contact/StoreContact";

/**
 * Small copy icon beside a section's eyebrow: the element `targetId` with a title and the shop's
 * name above it as one PNG on the clipboard, ready to paste into a chat.
 * Where a browser cannot copy pictures the PNG is saved instead.
 */
export function CopyPicture({ targetId, title, fileName }: { targetId: string; title: string; fileName: string }) {
  const { t } = useT();
  const contact = useStoreContact();
  const [state, setState] = useState<"idle" | "busy" | "copied" | "saved" | "failed">("idle");

  const draw = async (): Promise<Blob> => {
    const target = document.getElementById(targetId);
    if (!target) throw new Error("nothing to copy");
    // The library loads on the first click only.
    const { domToCanvas } = await import("modern-screenshot");
    // Phones: 1080 px wide. Desktop: 1.5 times what is on screen.
    const scale = Math.max(1.5, 1080 / target.offsetWidth);
    const shot = await domToCanvas(target, { scale });
    const pad = Math.round(shot.width * 0.025);
    const big = Math.round(shot.width * (target.offsetWidth < 640 ? 0.062 : 0.036));
    const small = Math.round(big * 0.52);
    const head = pad + big * 1.35 + small * 1.6 + pad * 0.6;
    const canvas = document.createElement("canvas");
    canvas.width = shot.width + pad * 2;
    canvas.height = Math.round(head + shot.height + pad);
    const c = canvas.getContext("2d");
    if (!c) throw new Error("no canvas");
    const font = getComputedStyle(document.body).fontFamily;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#0a3b26";
    c.font = `700 ${big}px ${font}`;
    c.fillText(title, canvas.width / 2, pad + big * 0.65);
    c.fillStyle = "#4b5563";
    c.font = `600 ${small}px ${font}`;
    c.fillText(`Arts Sports · artssportsbd.com · ${contact.phoneShown}`, canvas.width / 2, pad + big * 1.35 + small * 0.8);
    c.drawImage(shot, pad, Math.round(head));
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no picture"))), "image/png"));
  };

  const copy = async () => {
    if (state === "busy") return;
    setState("busy");
    const picture = draw();
    let result: typeof state;
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("no clipboard");
      // The promise goes in as it is, so Safari still counts the click.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
      result = "copied";
    } catch {
      try {
        const url = URL.createObjectURL(await picture);
        const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        result = "saved";
      } catch {
        result = "failed";
      }
    }
    setState(result);
    setTimeout(() => setState("idle"), 3000);
  };

  const Icon = state === "busy" ? Loader2 : state === "copied" ? Check : state === "saved" ? Download : Copy;
  const label = t(`common.copyPicture.${state}`);
  // Small and quiet on purpose (owner): mostly for the shop. The padding keeps it easy to tap.
  return (
    <span className="inline-flex items-center normal-case tracking-normal">
      <button type="button" onClick={() => void copy()} disabled={state === "busy"} aria-label={label} title={label} className="-my-3 -ml-2 p-3 text-on-surface-variant opacity-50 hover:opacity-100 focus-visible:opacity-100 transition-opacity">
        <Icon className={`w-3.5 h-3.5 ${state === "busy" ? "animate-spin" : ""}`} />
      </button>
      <span role="status" className="text-on-surface-variant">{state === "idle" ? "" : label}</span>
    </span>
  );
}
