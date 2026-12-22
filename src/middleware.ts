import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { OWNER_ID, SESSION_COOKIE, readSession, safeEqual } from "@/lib/session";

// Every page needs a login: a user account (Users page) or the owner login from Vercel
// (ADMIN_USER / ADMIN_PASSWORD, also as HTTP Basic for scripts). Runs on Node.js so it can
// check that the user is still active.
export const config = { runtime: "nodejs" };

const ADMIN_ONLY = ["/settings/users", "/debug"];

type Who = { id: string; name: string; role: "ADMIN" | "STAFF" };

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
  if (user && pass && scheme === "Basic" && encoded) {
    const [u, ...rest] = atob(encoded).split(":");
    if (safeEqual(u, user) && safeEqual(rest.join(":"), pass)) return { id: OWNER_ID, name: "Owner", role: "ADMIN" };
  }
  return null;
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Webhooks, cron jobs (own secret), the customer pages (/q/<token> quotes, /r/<token> ratings) and the login page are public.
  if (
    path.startsWith("/api/webhooks/") || path.startsWith("/q/") || path.startsWith("/r/") || path.startsWith("/api/cron/") ||
    path === "/login" || path === "/api/login" || path.startsWith("/legal/") || path.startsWith("/u/")
  ) return NextResponse.next();
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD) return new NextResponse("ADMIN_USER / ADMIN_PASSWORD not set", { status: 500 });

  const who = await whoIs(req);
  if (who) {
    if (who.role !== "ADMIN" && ADMIN_ONLY.some((p) => path === p || path.startsWith(p + "/"))) {
      return NextResponse.redirect(new URL("/?denied=1", req.url));
    }
    // Tell pages who is signed in (never trust these headers from the browser).
    const h = new Headers(req.headers);
    h.set("x-crm-user-id", who.id);
    h.set("x-crm-user-name", encodeURIComponent(who.name));
    h.set("x-crm-user-role", who.role);
    return NextResponse.next({ request: { headers: h } });
  }

  // Page visits go to the login page; anything else (scripts, server actions) gets 401.
  const wantsPage = req.method === "GET" && (req.headers.get("accept") ?? "").includes("text/html");
  if (wantsPage) {
    const url = new URL("/login", req.url);
    url.search = "";
    url.searchParams.set("next", path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return new NextResponse("Login required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="CRM"' } });
}
