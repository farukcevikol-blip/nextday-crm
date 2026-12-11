import { NextResponse } from "next/server";
import { qbAuthorizeUrl, qbConfigured } from "@/lib/quickbooks";

/** Starts "Connect to QuickBooks": sends the user to Intuit's consent page. */
export async function GET(req: Request) {
  if (!qbConfigured()) return NextResponse.redirect(new URL("/settings/quickbooks?error=QB_CLIENT_ID+and+QB_CLIENT_SECRET+are+not+set", req.url));
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(await qbAuthorizeUrl(state));
  res.cookies.set("qb_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}
