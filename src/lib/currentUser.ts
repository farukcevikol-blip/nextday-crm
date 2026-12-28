import { headers } from "next/headers";
import type { Role } from "./access";

export type CurrentUser = { id: string; name: string; role: Role };

/** The signed-in user, as the middleware checked it (headers it set on the request). */
export async function currentUser(): Promise<CurrentUser | null> {
  const h = await headers();
  const id = h.get("x-crm-user-id");
  if (!id) return null;
  const role = h.get("x-crm-user-role");
  return { id, name: decodeURIComponent(h.get("x-crm-user-name") ?? ""), role: role === "ADMIN" || role === "STAFF" ? role : "AGENT" };
}

export async function requireAdmin(): Promise<CurrentUser> {
  const u = await currentUser();
  if (!u || u.role !== "ADMIN") throw new Error("Only admins can do this");
  return u;
}

/** For actions behind pages agents can't open: an action can be called from any page, so the page check is not enough. */
export async function requireStaff(): Promise<CurrentUser> {
  const u = await currentUser();
  if (!u || u.role === "AGENT") throw new Error("Not allowed for this login");
  return u;
}
