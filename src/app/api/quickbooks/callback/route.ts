import { NextResponse, type NextRequest } from "next/server";
import { qbConnect } from "@/lib/quickbooks";

/** Intuit sends the user back here after they approve the connection. */
export async function GET(req: NextRequest) {
  const u = req.nextUrl;
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/settings/quickbooks?${q}`, req.url));
    res.cookies.delete("qb_state");
    return res;
  };
  if (u.searchParams.get("error")) return back(`error=${encodeURIComponent(u.searchParams.get("error")!)}`);
  const code = u.searchParams.get("code");
  const realmId = u.searchParams.get("realmId");
  const state = u.searchParams.get("state");
  if (!code || !realmId || !state || state !== req.cookies.get("qb_state")?.value) return back("error=Connection+expired%2C+please+try+again");
  try {
    await qbConnect(code, realmId);
  } catch (e) {
    return back(`error=${encodeURIComponent(String((e as Error).message ?? e).slice(0, 200))}`);
  }
  return back("ok=1");
}
