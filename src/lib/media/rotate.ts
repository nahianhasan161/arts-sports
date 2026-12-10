import { appendImageFiles } from "./client-optimize";
import type { ProductImage } from "@/types";

/** Browser-side turning of a picture by quarter turns, clockwise. */
export async function rotateImage(source: Blob, quarterTurns: number, name = "upload"): Promise<File> {
  const turns = ((quarterTurns % 4) + 4) % 4;
  const bitmap = await createImageBitmap(source);
  try {
    const sideways = turns % 2 === 1;
    const canvas = document.createElement("canvas");
    canvas.width = sideways ? bitmap.height : bitmap.width;
    canvas.height = sideways ? bitmap.width : bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot rotate pictures");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((turns * Math.PI) / 2);
    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);

    const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
    let blob = await encode("image/webp");
    // Older Safari cannot write WebP and hands back a (large) PNG instead.
    if (blob && blob.type !== "image/webp" && source.type === "image/jpeg") blob = await encode("image/jpeg");
    if (!blob) throw new Error("This browser cannot rotate pictures");

    const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/jpeg" ? "jpg" : "png";
    return new File([blob], `${name.replace(/\.[^./\\]+$/, "") || "upload"}.${ext}`, { type: blob.type, lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}

/**
 * Turns a saved product picture and stores the result in its place. The bytes
 * must come from this origin: the public media host sends no CORS header, and on
 * the live site a plain /api/media link redirects there. `raw=1` makes the guard
 * (workers/guard/) answer with the file itself.
 */
export async function rotateProductImage(image: ProductImage, quarterTurns: number): Promise<{ images: ProductImage[]; url: string }> {
  const source = await fetch(`/api/media/${image.storage_path}?raw=1`);
  if (!source.ok) throw new Error("Could not read the picture to rotate it");
  const file = await rotateImage(await source.blob(), quarterTurns, image.storage_path.split("/").pop());

  const form = new FormData();
  form.append("image_id", image.id);
  await appendImageFiles(form, [file]);
  const res = await fetch(`/api/admin/products/${image.product_id}/media`, { method: "PUT", body: form });
  const body: { error?: string; data?: ProductImage[] } = await res.json().catch(() => ({}));
  const url = body.data?.find((i) => i.id === image.id)?.url;
  if (!res.ok || !body.data || !url) throw new Error(body.error ?? "Could not save the rotated picture");
  return { images: body.data, url };
}
