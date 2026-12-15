import { addDays, todayEastern } from "@/lib/calendar";
import { syncZoomCallHistory } from "@/lib/callReport";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Nightly (vercel.json): complete the Reports page's calls from Zoom's call history (yesterday + today). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const fromVercelCron = (req.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
  if (secret ? auth !== `Bearer ${secret}` : !fromVercelCron) return new Response("Unauthorized", { status: 401 });
  const today = todayEastern();
  const r = await syncZoomCallHistory(addDays(today, -1), today);
  return Response.json({ ok: !r.error, ...r });
}
