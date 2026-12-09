import { optimizeImageFile } from "@/lib/media/client-optimize";

/**
 * Staff picture upload for the design catalogue and fabrics (browser only).
 * Pictures are made smaller first (like product photos): phone photos are
 * often over the 5 MB limit, which made uploads fail. The error names the
 * file, so staff know which one to fix. Returns the storage path to send to
 * the admin API.
 */
export async function uploadStaffImage(file: File, kind: "gallery" | "fabric" = "gallery"): Promise<string> {
  const small = await optimizeImageFile(file, { maxWidth: 2400, maxHeight: 2400, quality: 0.85 }).catch(() => file);
  const form = new FormData();
  form.append("file", small, small.name || file.name);
  form.append("kind", kind);
  const res = await fetch("/api/custom-jersey/upload", { method: "POST", body: form }).catch(() => null);
  const json = res ? await res.json().catch(() => ({})) : {};
  if (!res?.ok) throw new Error(`${file.name}: ${json.error ?? "Upload failed"}`);
  return json.path as string;
}
