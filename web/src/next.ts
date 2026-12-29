/** Where to go after signing in: back to an AI app's request, or to the page that asked. */
export function nextPage(search: string, origin: string): string {
  const query = new URLSearchParams(search);
  if (query.has("client_id")) {
    // The server checks the request again, so its old signature isn't needed.
    for (const key of [...query.keys()]) if (["sig", "exp", "prompt"].includes(key) || key.startsWith("ba_")) query.delete(key);
    return `/api/auth/oauth2/authorize?${query}`;
  }
  const next = URL.parse(query.get("next") || "/studio", origin);
  return next?.origin === origin ? next.pathname.replace(/^\/+/, "/") + next.search + next.hash : "/studio";
}
