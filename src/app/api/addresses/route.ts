import { NextResponse, type NextRequest } from "next/server";
import { MIN_ADDRESS_QUERY, googlePlace, searchGoogle } from "@/lib/addressSuggest";

/** Staff only (middleware), used when GOOGLE_PLACES_KEY is set: address suggestions (?q=) and the full address of a picked Google line (?place=). */
export async function GET(req: NextRequest) {
  if (!process.env.GOOGLE_PLACES_KEY) return NextResponse.json({ error: "Not set up" }, { status: 404 });
  const p = req.nextUrl.searchParams;
  const session = (p.get("session") ?? "").replace(/[^\w-]/g, "").slice(0, 36);
  const place = p.get("place");
  const q = (p.get("q") ?? "").trim().slice(0, 120);
  try {
    if (place) return NextResponse.json({ address: await googlePlace(place.slice(0, 300), session) });
    return NextResponse.json({ suggestions: q.length < MIN_ADDRESS_QUERY ? [] : await searchGoogle(q, session) });
  } catch (e) {
    console.error("address search failed:", e instanceof Error ? e.message : "unknown error");
    return NextResponse.json({ error: "Address search is not available" }, { status: 502 });
  }
}
