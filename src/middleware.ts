import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { checkPassword } from "@/lib/passwords";
import { agentMayOpen, type Role } from "@/lib/access";
import { OWNER_ID, SESSION_COOKIE, readSession, safeEqual } from "@/lib/session";

// Every page needs a login: a user account (Users page) or the owner login from Vercel
// (ADMIN_USER / ADMIN_PASSWORD, also as HTTP Basic for scripts). Runs on Node.js so it can
// check that the user is still active.
// Static files (CSS, scripts, logo) are public so the login page looks right before sign-in.
export const config = { runtime: "nodejs", matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.webp).*)"] };

const ADMIN_ONLY = ["/settings/users", "/settings/email-leads", "/debug"];

type Who = { id: string; name: string; role: Role };

async function whoIs(req: NextRequest): Promise<Who | null> {
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASSWORD;
  const s = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (s?.userId === OWNER_ID) return { id: OWNER_ID, name: "Owner", role: "ADMIN" };
  if (s) {
    const u = await prisma.user.findUnique({ where: { id: s.userId }, select: { id: true, name: true, role: true, active: true, sessionVersion: true } });
    if (u && u.active && u.sessionVersion === s.version) return { id: u.id, name: u.name, role: u.role };
  }
  const [scheme, encoded] = (req.headers.get("authorization") ?? "").split(" ");
  if (scheme === "Basic" && encoded) {
    let u = "", pw = "";
    try {
      const [a, ...rest] = atob(encoded).split(":");
      u = a.trim();
      pw = rest.join(":");
    } catch {
      return null;
    }
    if (user && pass && safeEqual(u, user) && safeEqual(pw, pass)) return { id: OWNER_ID, name: "Owner", role: "ADMIN" };
    // User accounts work here too (Safari sometimes shows its own sign-in box).
    const acc = await prisma.user.findUnique({ where: { username: u.toLowerCase() } });
    if (acc?.active && (await checkPassword(pw, acc.passwordHash))) return { id: acc.id, name: acc.name, role: acc.role };
  }
  return null;
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Only this file says who is signed in: drop these headers if the browser sent them.
  const h = new Headers(req.headers);
  for (const k of ["x-crm-user-id", "x-crm-user-name", "x-crm-user-role"]) h.delete(k);
  // Webhooks, cron jobs (own secret), the customer pages (/q/<token> quotes, /r/<token> ratings), the agents' sign-up link (/join/<token>) and the login page are public.
  if (
    path.startsWith("/api/webhooks/") || path.startsWith("/q/") || path.startsWith("/r/") || path.startsWith("/api/cron/") ||
    path === "/login" || path === "/api/login" || path.startsWith("/legal/") || path.startsWith("/u/") || path.startsWith("/join/")
  ) return NextResponse.next({ request: { headers: h } });
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD) return new NextResponse("ADMIN_USER / ADMIN_PASSWORD not set", { status: 500 });

  const who = await whoIs(req);
  if (who) {
    if (who.role !== "ADMIN" && ADMIN_ONLY.some((p) => path === p || path.startsWith(p + "/"))) {
      return NextResponse.redirect(new URL("/?denied=1", req.url));
    }
    if (who.role === "AGENT" && !agentMayOpen(path, req.nextUrl.searchParams)) {
      if (req.method !== "GET" || path.startsWith("/api/")) return new NextResponse("Not allowed for this login", { status: 403 });
      return NextResponse.redirect(new URL("/?denied=1", req.url));
    }
    // Tell pages who is signed in.
    h.set("x-crm-user-id", who.id);
    h.set("x-crm-user-name", encodeURIComponent(who.name));
    h.set("x-crm-user-role", who.role);
    return NextResponse.next({ request: { headers: h } });
  }

  // Page visits go to the login page; anything else (scripts, server actions) gets 401.
  // Every GET outside /api is a page visit: Safari does not always say it accepts text/html.
  const wantsPage = req.method === "GET" && (!path.startsWith("/api/") || (req.headers.get("accept") ?? "").includes("text/html"));
  if (wantsPage) {
    const url = new URL("/login", req.url);
    url.search = "";
    url.searchParams.set("next", path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  // No WWW-Authenticate header: it makes browsers pop up their own sign-in box instead of
  // our login page. Scripts send Basic auth up front (curl -u) and still work.
  return new NextResponse("Login required", { status: 401 });
}
