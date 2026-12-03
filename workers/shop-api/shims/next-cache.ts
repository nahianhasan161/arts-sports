/**
 * Stand-in for `next/cache` in the shop API Worker. There is no Next.js cache
 * here: revalidation is a no-op (the storefront is saved as files at deploy and
 * refreshed by "Publish site"), and unstable_cache just calls the function.
 */
export function revalidatePath(): void {}
export function revalidateTag(): void {}
export function unstable_noStore(): void {}
export function unstable_cache<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return fn;
}
export const unstable_cacheLife = () => {};
export const unstable_cacheTag = () => {};
