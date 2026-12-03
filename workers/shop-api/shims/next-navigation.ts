/** Stand-in for `next/navigation` server helpers, should a route call them. */
export function notFound(): never {
  throw Object.assign(new Error("NEXT_NOT_FOUND"), { status: 404 });
}
export function redirect(url: string): never {
  throw Object.assign(new Error("NEXT_REDIRECT"), { status: 307, location: url });
}
export const permanentRedirect = (url: string): never => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { status: 308, location: url });
};
