import { sendDueRatingRequests } from "@/lib/ratingRequest";

export const dynamic = "force-dynamic";

/** Hourly (vercel.json): send "How was your cleaning?" emails for finished jobs. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const fromVercelCron = (req.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
  if (secret ? auth !== `Bearer ${secret}` : !fromVercelCron) return new Response("Unauthorized", { status: 401 });
  const sent = await sendDueRatingRequests();
  return Response.json({ ok: true, sent });
}
