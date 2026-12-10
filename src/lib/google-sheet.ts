/** Google Sheets link -> its CSV export URL, or null. */
export function sheetCsvUrl(link: string): string | null {
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return null;
  }
  if (u.hostname !== "docs.google.com") return null;
  const gid = u.searchParams.get("gid") ?? u.hash.match(/gid=(\d+)/)?.[1] ?? null;
  // "Publish to the web" link: /spreadsheets/d/e/<id>/pubhtml
  const pub = u.pathname.match(/^\/spreadsheets\/d\/e\/([\w-]+)/);
  if (pub) return `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?output=csv${gid ? `&gid=${gid}` : ""}`;
  const id = u.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,})/);
  if (id) return `https://docs.google.com/spreadsheets/d/${id[1]}/export?format=csv${gid ? `&gid=${gid}` : ""}`;
  return null;
}
