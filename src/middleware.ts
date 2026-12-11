import { NextResponse, type NextRequest } from "next/server";

// Phase 1: one shared login for the office (HTTP Basic). Per-agent logins come later.
export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Webhooks and the customer-facing quote pages (/q/<secret token>) are public.
  if (path.startsWith("/api/webhooks/") || path.startsWith("/q/")) return NextResponse.next();
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASSWORD;
  if (!user || !pass) return new NextResponse("ADMIN_USER / ADMIN_PASSWORD not set", { status: 500 });
  const header = req.headers.get("authorization") ?? "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded) {
    const [u, ...rest] = atob(encoded).split(":");
    if (u === user && rest.join(":") === pass) return NextResponse.next();
  }
  return new NextResponse("Login required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="CRM"' },
  });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.webp).*)"] };
