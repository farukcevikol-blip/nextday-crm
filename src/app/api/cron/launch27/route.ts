import { launch27ApiConfigured, syncLaunch27FromApi } from "@/lib/launch27Api";
import { checkLeadsAgainstLaunch27, bookLeadsInBookingNotes, markRecurringClients, restoreReturningLeads } from "@/lib/existingLeads";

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
    const sync = await syncLaunch27FromApi({ deadlineMs: 200_000 });
    // New leads: already a Launch27 customer? Then not a new lead.
    const existing = await checkLeadsAgainstLaunch27({ deadlineMs: 40_000, limit: 60 }).catch((e) => ({ error: String(e) }));
    // Leads whose phone is in a booking's notes (someone else booked for them) are Booked.
    const inNotes = await bookLeadsInBookingNotes().catch((e) => ({ error: String(e) }));
    // Existing customers with a recurring plan are taken off the Leads page.
    const recurring = await markRecurringClients({ deadlineMs: 30_000 }).catch((e) => ({ error: String(e) }));
    // Customers whose last cleaning was over 12 months ago are leads again.
    const returning = await restoreReturningLeads({ deadlineMs: 20_000 }).catch((e) => ({ error: String(e) }));
    return Response.json({ ok: true, ...sync, existing, inNotes, recurring, returning });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}
