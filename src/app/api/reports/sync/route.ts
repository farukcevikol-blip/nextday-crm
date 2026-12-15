import { addDays, todayEastern } from "@/lib/calendar";
import { syncZoomCallHistory, syncZoomSms } from "@/lib/callReport";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Logged-in only (middleware). ?what=texts|calls&days=N — same as the Sync buttons, but answers with JSON. */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const days = Math.min(Math.max(Number(url.searchParams.get("days") ?? 1) || 1, 1), 30);
  const today = todayEastern();
  const from = addDays(today, -(days - 1));
  const r = url.searchParams.get("what") === "calls" ? await syncZoomCallHistory(from, today) : await syncZoomSms(from, today);
  return Response.json({ from, to: today, ...r });
}
