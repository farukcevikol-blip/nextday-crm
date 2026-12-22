// Login cookies. Uses Web Crypto so it runs in middleware and in route handlers.
//
// Cookie = "<userId>.<sessionVersion>.<expires>.<signature>". userId "owner" is the
// ADMIN_USER / ADMIN_PASSWORD login from Vercel. Signed with SESSION_SECRET (or
// ADMIN_PASSWORD), so changing it signs everyone out. Older cookies (an HMAC of the
// owner login, before user accounts) are still accepted as the owner.

export const SESSION_COOKIE = "crm_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
export const OWNER_ID = "owner";

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

const secret = () => process.env.SESSION_SECRET || `${process.env.ADMIN_USER ?? ""}:${process.env.ADMIN_PASSWORD ?? ""}`;

/** Old owner cookie (before user accounts). */
export async function sessionToken(user: string, pass: string): Promise<string> {
  return hmac(`${user}:${pass}`, "nextday-crm-session-v1");
}

export async function makeSession(userId: string, version: number, now = Date.now()): Promise<string> {
  const body = `${userId}.${version}.${Math.floor(now / 1000) + SESSION_MAX_AGE}`;
  return `${body}.${await hmac(secret(), body)}`;
}

/** The signed-in user id and session version, or null. Does not check the database. */
export async function readSession(cookie: string | undefined, now = Date.now()): Promise<{ userId: string; version: number } | null> {
  if (!cookie) return null;
  const parts = cookie.split(".");
  if (parts.length === 1) {
    const u = process.env.ADMIN_USER, p = process.env.ADMIN_PASSWORD;
    return u && p && safeEqual(cookie, await sessionToken(u, p)) ? { userId: OWNER_ID, version: 0 } : null;
  }
  if (parts.length !== 4) return null;
  const [userId, v, exp, sig] = parts;
  if (!safeEqual(sig, await hmac(secret(), `${userId}.${v}.${exp}`))) return null;
  if (Number(exp) * 1000 < now) return null;
  return { userId, version: Number(v) };
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Only allow redirects back into this site. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
