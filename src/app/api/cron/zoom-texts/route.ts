import { todayEastern } from "@/lib/calendar";
import { syncZoomSms } from "@/lib/callReport";
import { zoomApiConfigured } from "@/lib/zoomApi";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Every 15 minutes (vercel.json): read today's Zoom Phone texts and copy any the webhook missed
 * onto the leads' / customers' Texts pages (and the Reports text counts).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const fromVercelCron = (req.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
  if (secret ? auth !== `Bearer ${secret}` : !fromVercelCron) return new Response("Unauthorized", { status: 401 });
  if (!zoomApiConfigured()) return Response.json({ ok: false, error: "Zoom API not configured" });
  const today = todayEastern();
  const r = await syncZoomSms(today, today, 90_000).catch((e) => ({ stored: 0, conversation: 0, error: String(e) }));
  return Response.json({ ok: !r.error, ...r });
}
