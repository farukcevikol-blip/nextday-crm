import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, safeEqual, sessionToken } from "@/lib/session";

// Phase 1: one shared login for the office. Works two ways:
// HTTP Basic (browser popup) or the /login page, which sets a session cookie.
// Per-agent logins come later.
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Webhooks, cron jobs (own secret), the customer pages (/q/<token> quotes, /r/<token> ratings) and the login page are public.
  if (
    path.startsWith("/api/webhooks/") || path.startsWith("/q/") || path.startsWith("/r/") || path.startsWith("/api/cron/") ||
    path === "/login" || path === "/api/login" || path.startsWith("/legal/") || path.startsWith("/u/")
  ) return NextResponse.next();
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASSWORD;
  if (!user || !pass) return new NextResponse("ADMIN_USER / ADMIN_PASSWORD not set", { status: 500 });

  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  if (cookie && safeEqual(cookie, await sessionToken(user, pass))) return NextResponse.next();

  const header = req.headers.get("authorization") ?? "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded) {
    const [u, ...rest] = atob(encoded).split(":");
    if (safeEqual(u, user) && safeEqual(rest.join(":"), pass)) return NextResponse.next();
  }

  // Page visits go to the login page; anything else (scripts, server actions) gets 401.
  const wantsPage = req.method === "GET" && (req.headers.get("accept") ?? "").includes("text/html");
  if (wantsPage) {
    const url = new URL("/login", req.url);
    url.search = "";
    url.searchParams.set("next", path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return new NextResponse("Login required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="CRM"' },
  });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.webp).*)"] };
