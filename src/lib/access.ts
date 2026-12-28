export type Role = "ADMIN" | "STAFF" | "AGENT";

/** The menu pages an agent login has (user's list). Everything not named in this file is closed to agents. */
export const AGENT_MENU = ["/", "/today", "/leads", "/customers", "/bookings", "/quotes", "/scheduler"];

// Lists that open from those pages (dashboard numbers, the search box), plus the audio player, address search and sign out.
const AGENT_ALSO = ["/search", "/calls", "/texts", "/api/recordings", "/api/addresses", "/api/logout"];
// Under an open page, but not for agents: whole-list downloads and the Launch27 import.
const AGENT_CLOSED = ["/customers/export", "/bookings/export", "/bookings/import"];

const under = (path: string, p: string) => path === p || (p !== "/" && path.startsWith(p + "/"));

/** May an agent login open this address? */
export function agentMayOpen(pathname: string, params: URLSearchParams): boolean {
  let path: string;
  try {
    path = decodeURIComponent(pathname).replace(/\/+$/, "") || "/";
  } catch {
    return false;
  }
  if (AGENT_CLOSED.some((p) => under(path, p))) return false;
  if (/^\/agents\/[^/]+\/bookings$/.test(path)) return true; // the dashboard's booking numbers
  if (path === "/recordings") return !!params.get("lead"); // "+2 more" on a lead, not the whole list
  return [...AGENT_MENU, ...AGENT_ALSO].some((p) => under(path, p));
}
