/**
 * The R2 bucket as a Workers binding, when the running Worker has one.
 *
 * Why: the S3 path in storage.ts (AWS SDK, request signing over every byte)
 * costs far more than the Workers Free 10 ms CPU for a 5-15 MB customer
 * design file. Through a binding the bytes go to R2 without JavaScript
 * touching them. The shop API Worker (workers/shop-api/index.ts) registers its
 * `MEDIA` binding here; anywhere else nothing is registered and storage.ts
 * keeps using the S3 API.
 *
 * Used only when the binding's bucket is the bucket the env names (R2_BUCKET),
 * so a mismatched wrangler.jsonc never writes to the wrong bucket.
 */

/** The part of the Workers R2Bucket type used here (no Workers types in this project). */
export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<{
    body: ReadableStream;
    size: number;
    httpEtag: string;
    httpMetadata?: { contentType?: string };
  } | null>;
}

let bound: { bucket: R2BucketLike; name: string } | null = null;

export function setR2Binding(bucket: R2BucketLike | undefined, name: string | undefined): void {
  bound = bucket && name ? { bucket, name } : null;
}

/** The binding, if one is registered for this bucket name. */
export function r2Binding(bucketName: string): R2BucketLike | null {
  return bound && bound.name === bucketName ? bound.bucket : null;
}
