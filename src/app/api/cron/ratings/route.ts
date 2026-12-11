import { sendDueRatingRequests } from "@/lib/ratingRequest";
import { retryDirectCalls } from "@/lib/directCalls";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Hourly (vercel.json): send "How was your cleaning?" emails for finished jobs, and retry
 * agents' direct-line calls whose Zoom transcript was not ready yet. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const fromVercelCron = (req.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
  if (secret ? auth !== `Bearer ${secret}` : !fromVercelCron) return new Response("Unauthorized", { status: 401 });
  const sent = await sendDueRatingRequests();
  const directChecked = await retryDirectCalls(30).catch(() => 0);
  return Response.json({ ok: true, sent, directChecked });
}
