import { headers } from "next/headers";

export type CurrentUser = { id: string; name: string; role: "ADMIN" | "STAFF" };

/** The signed-in user, as the middleware checked it (headers it set on the request). */
export async function currentUser(): Promise<CurrentUser | null> {
  const h = await headers();
  const id = h.get("x-crm-user-id");
  if (!id) return null;
  return { id, name: decodeURIComponent(h.get("x-crm-user-name") ?? ""), role: h.get("x-crm-user-role") === "ADMIN" ? "ADMIN" : "STAFF" };
}

export async function requireAdmin(): Promise<CurrentUser> {
  const u = await currentUser();
  if (!u || u.role !== "ADMIN") throw new Error("Only admins can do this");
  return u;
}
