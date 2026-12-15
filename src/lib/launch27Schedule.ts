import { prisma } from "./db";
import { normalizeLaunch27Body, parseLaunch27Event } from "./launch27";
import { normalizeName } from "./phone";
import { findAgentByName } from "./ingest";
import { COMPANY_NUMBERS } from "./existingBookings";

/** Marks bookings this sync created (existing customers; no lead behind them). */
export const L27_SYNC = "launch27";

type Raw = Record<string, unknown>;

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

/** "7:00am - 8:00am" → 420 (minutes after midnight). */
export function parseStartMin(serviceTime: string, timestamp?: string): number | null {
  const m = serviceTime.match(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/i);
  if (m) {
    let h = Number(m[1]) % 12;
    if (m[3].toLowerCase() === "p") h += 12;
    return h * 60 + Number(m[2] ?? 0);
  }
  const t = timestamp?.match(/T(\d{2}):(\d{2})/);
  return t ? Number(t[1]) * 60 + Number(t[2]) : null;
}

/** Launch27 time estimate ("2 hours 30 minutes"), else "up to 3 hours" in the service name, else 3 h. */
export function parseDurationMin(timeEstimate: string, service: string): number {
  const h = Number(timeEstimate.match(/(\d+(?:\.\d+)?)\s*h/i)?.[1] ?? 0);
  const m = Number(timeEstimate.match(/(\d+)\s*m/i)?.[1] ?? 0);
  if (h * 60 + m > 0) return Math.round(h * 60 + m);
  const upTo = service.match(/up to\s+(\d+(?:\.\d+)?)\s*hours?/i);
  if (upTo) return Math.round(Number(upTo[1]) * 60);
  return 180;
}

/** Scheduling details of a Launch27 booking webhook (raw Zapier payload). */
export function scheduleFields(raw: Raw) {
  const service = str(raw.service);
  const date = str(raw.service_date).slice(0, 10);
  return {
    serviceDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null,
    startMin: parseStartMin(str(raw.service_time), str(raw.service_date_timestamp)),
    durationMin: parseDurationMin(str(raw.time_estimate) || str(raw.duration), service),
    address: str(raw.address) || null,
    city: str(raw.city) || null,
    state: str(raw.state) || null,
    zip: str(raw.zip) || null,
    frequency: str(raw.frequency) || null,
    serviceType: str(raw.service_type) || null,
    package: service || null,
  };
}

/** First team named in Launch27's "assigned_teams" ("Gloria - 0.00%, Saili"); a new team name is added. */
export async function teamFor(assigned: string) {
  const names = assigned.split(/[,;]/).map((x) => x.replace(/-\s*[\d.]+%.*$/, "").trim()).filter(Boolean);
  if (!names.length) return null;
  const teams = await prisma.team.findMany({ select: { id: true, name: true } });
  for (const n of names) {
    const t = teams.find((x) => normalizeName(x.name) === normalizeName(n));
    if (t) return t.id;
  }
  const order = (await prisma.team.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0;
  return (await prisma.team.create({ data: { name: names[0], sortOrder: order + 1 } })).id;
}

/**
 * Put a booking made in Launch27 on the CRM scheduler. New-customer bookings already have
 * a CRM booking (made by ingest) and only get their date, time, team and address; bookings
 * of existing customers are created here, linked to a customer record (never a lead).
 * Launch27's own automatic recurring copies ("System") are skipped: the scheduler already
 * shows the next visits of a recurring booking.
 */
export async function syncLaunch27Booking(rawBody: unknown, opts: { updateOnly?: boolean } = {}): Promise<"skipped" | "updated" | "created"> {
  const raw = (rawBody ?? {}) as Raw;
  const parsed = parseLaunch27Event(normalizeLaunch27Body(raw, "booking_created"));
  if (!parsed.ok) return "skipped";
  const e = parsed.event;
  if (/^system$/i.test(e.created_by ?? "")) return "skipped";
  if (e.customer_phone && COMPANY_NUMBERS.has(e.customer_phone)) return "skipped";
  const existing = await prisma.booking.findUnique({ where: { launch27Id: e.id } });
  // Team changes only touch bookings already on the scheduler (not ones made before it started).
  if (!existing && opts.updateOnly) return "skipped";
  const f = scheduleFields(raw);
  const teamId = await teamFor(str(raw.assigned_teams));
  if (existing) {
    const known = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== null && v !== ""));
    await prisma.booking.update({ where: { id: existing.id }, data: { ...known, ...(teamId ? { teamId } : {}) } });
    return "updated";
  }
  const customer =
    (e.customer_phone ? await prisma.customer.findFirst({ where: { phone: e.customer_phone } }) : null) ??
    (e.customer_email ? await prisma.customer.findFirst({ where: { email: e.customer_email } }) : null) ??
    (await prisma.customer.create({
      data: { name: e.customer_name ?? null, phone: e.customer_phone, email: e.customer_email, address: f.address, city: f.city, state: f.state, zip: f.zip, source: "launch27" },
    }));
  const agent = e.created_by
    ? ((await prisma.agent.findUnique({ where: { launch27Name: e.created_by } })) ?? (await findAgentByName(e.created_by)))
    : null;
  await prisma.booking.create({
    data: {
      launch27Id: e.id,
      amount: e.amount ?? null,
      ...f,
      teamId,
      customerId: customer.id,
      agentId: agent?.id ?? null,
      createdBy: L27_SYNC,
    },
  });
  return "created";
}

/**
 * Add Launch27 bookings logged since `since` that are not on the scheduler yet, then apply
 * later cancellations / completions from the log.
 */
export async function backfillLaunch27Schedule(since: Date) {
  const events = await prisma.webhookEvent.findMany({
    where: { source: "launch27", event: { in: ["booking_created", "booking_cancelled", "booking_completed"] }, createdAt: { gte: since } },
    orderBy: { createdAt: "asc" },
  });
  const counts = { created: 0, updated: 0, skipped: 0 };
  for (const w of events) {
    if (w.event === "booking_created") {
      counts[await syncLaunch27Booking(w.body)]++;
      continue;
    }
    const p = parseLaunch27Event(normalizeLaunch27Body(w.body, w.event));
    if (p.ok) await applyLaunch27Status(p.event.event, p.event.id, w.createdAt);
  }
  return counts;
}

/** Cancellations / completions of existing customers' bookings (new customers' go through ingest). */
export async function applyLaunch27Status(event: string, launch27Id: string, at = new Date()) {
  if (event !== "booking_cancelled" && event !== "booking_completed") return;
  await prisma.booking.updateMany({
    where: { launch27Id, createdBy: L27_SYNC },
    data: event === "booking_cancelled" ? { status: "CANCELLED", cancelledAt: at } : { status: "COMPLETED", completedAt: at },
  });
}
