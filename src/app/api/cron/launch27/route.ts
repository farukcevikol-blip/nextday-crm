import { launch27ApiConfigured, syncLaunch27FromApi } from "@/lib/launch27Api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Every 15 minutes (vercel.json): read Launch27 bookings directly (replaces the Zapier webhooks). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const fromVercelCron = (req.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
  if (secret ? auth !== `Bearer ${secret}` : !fromVercelCron) return new Response("Unauthorized", { status: 401 });
  if (!launch27ApiConfigured()) return Response.json({ ok: false, error: "LAUNCH27_EMAIL / LAUNCH27_PASSWORD not set" });
  try {
    return Response.json({ ok: true, ...(await syncLaunch27FromApi({ deadlineMs: 240_000 })) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}
