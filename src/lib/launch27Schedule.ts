import { prisma } from "./db";
import { normalizeLaunch27Body, parseLaunch27Event } from "./launch27";
import { normalizeName } from "./phone";
import { findAgentByName } from "./ingest";
import { COMPANY_NUMBERS } from "./existingBookings";
import { markExistingCustomerLead } from "./existingLeads";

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

/** "10:00am - 2:00pm" → 840 (end of the range), else null. */
export function parseEndMin(serviceTime: string): number | null {
  const all = [...serviceTime.matchAll(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/gi)];
  if (all.length < 2) return null;
  const m = all[1];
  let h = Number(m[1]) % 12;
  if (m[3].toLowerCase() === "p") h += 12;
  return h * 60 + Number(m[2] ?? 0);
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

/** First non-empty value of these keys (keys compared lower-case, spaces → _). */
function pick(raw: Raw, ...keys: string[]): string {
  const norm: Raw = {};
  for (const [k, v] of Object.entries(raw)) norm[k.trim().toLowerCase().replace(/[\s-]+/g, "_")] = v;
  for (const k of keys) {
    const v = str(norm[k]);
    if (v) return v;
  }
  return "";
}

/** "$1,050.00" / "-10" → number; "" → null. */
export function moneyValue(v: string): number | null {
  if (!v) return null;
  const neg = /^\s*(-|\()/.test(v);
  const n = Number(v.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || v.replace(/[^0-9]/g, "") === "") return null;
  return neg ? -n : n;
}

/** Price breakdown of a Launch27 booking (only the parts Launch27 sent). */
export function priceFields(raw: Raw) {
  const m = (...keys: string[]) => moneyValue(pick(raw, ...keys));
  const p = {
    servicePrice: m("service_price", "service_total", "price", "subtotal", "sub_total", "base_price"),
    extrasAmount: m("extras_price", "extras_total", "extras_amount", "extra_price"),
    discountAmount: m("discount_amount", "discount", "discount_total", "coupon_discount"),
    adjustment: m("adjustment", "price_adjustment", "adjustment_amount", "adjust_price", "adjustments"),
    tip: m("tip", "tips", "tip_amount"),
    amount: m("final_price", "total", "amount", "final_amount", "total_price"),
    discountCode: pick(raw, "discount_code", "coupon_code") || null,
    paymentMethod: pick(raw, "payment_method") || null,
    extraHours: moneyValue(pick(raw, "extra_hours", "extra_labor_hours")),
  };
  // Launch27 sent the service price and the total but no adjustment line: the difference is the adjustment.
  if (p.adjustment == null && p.servicePrice != null && p.amount != null) {
    const diff = p.amount - (p.servicePrice + (p.extrasAmount ?? 0) - (p.discountAmount ?? 0) + (p.tip ?? 0));
    p.adjustment = Math.round(diff * 100) / 100;
  }
  return p;
}

/** Scheduling details of a Launch27 booking webhook (raw Zapier payload). */
export function scheduleFields(raw: Raw) {
  const service = str(raw.service);
  const date = str(raw.service_date).slice(0, 10);
  const serviceTime = str(raw.service_time);
  const startMin = parseStartMin(serviceTime, str(raw.service_date_timestamp));
  const estimate = pick(raw, "time_estimate", "duration", "estimated_time", "length");
  const endMin = parseEndMin(serviceTime);
  // The booking's own time range ("10:00am - 2:00pm", as Launch27's booking header shows it) wins;
  // no range → Launch27's estimate, else the package.
  const durationMin =
    startMin != null && endMin != null && endMin > startMin ? endMin - startMin : parseDurationMin(estimate, service);
  return {
    serviceDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null,
    startMin,
    durationMin,
    address: str(raw.address) || null,
    city: str(raw.city) || null,
    state: str(raw.state) || null,
    zip: str(raw.zip) || null,
    frequency: str(raw.frequency) || null,
    serviceType: str(raw.service_type) || null,
    package: service || null,
    notes: str(raw.staff_notes).trim() || null, // Launch27 "Staff Notes"
    customerNotes: str(raw.customer_notes).trim() || null,
  };
}

/** Team names in Launch27's "assigned_teams": "Assigned team(s): Gloria - 0.00%, Saili" → ["Gloria", "Saili"]. */
export function teamNames(assigned: string): string[] {
  return assigned
    .replace(/^\s*assigned\s+teams?(\s*\(s\))?\s*:\s*/i, "")
    .split(/[,;]/)
    .map((x) => x.replace(/-\s*[\d.]+%.*$/, "").trim())
    .filter(Boolean);
}

/** First team named in Launch27's "assigned_teams" ("Gloria - 0.00%, Saili"); a new team name is added. */
export async function teamFor(assigned: string) {
  const names = teamNames(assigned);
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
/** Launch27 created_at, if it is a real time not in the future. */
export function madeAt(raw: Raw): Date | null {
  const v = raw.created_at;
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  const t = d.getTime();
  return Number.isNaN(t) || t > Date.now() + 6e4 || t < Date.now() - 120 * 864e5 ? null : d;
}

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
  const f = { ...scheduleFields(raw), ...priceFields(raw) };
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
      ...f,
      amount: f.amount ?? e.amount ?? null,
      teamId,
      customerId: customer.id,
      agentId: agent?.id ?? null,
      createdBy: L27_SYNC,
      // Booked on = when it was made in Launch27, not when the CRM read it.
      ...(madeAt(raw) ? { createdAt: madeAt(raw)! } : {}),
    },
  });
  // The next visit of a plan says nothing about the customer's lead (they may be this month's new customer).
  if (raw.auto_visit === "true") return "created";
  try {
    await markExistingCustomerLead({ phone: e.customer_phone, email: e.customer_email }, madeAt(raw) ?? new Date());
  } catch (err) {
    console.error("existing customer lead", err);
  }
  return "created";
}

/**
 * Add Launch27 bookings logged since `since` that are not on the scheduler yet, then apply
 * later cancellations / completions from the log.
 */
export async function backfillLaunch27Schedule(since: Date) {
  const events = await prisma.webhookEvent.findMany({
    where: { source: "launch27", event: { in: ["booking_created", "booking_assigned", "booking_cancelled", "booking_completed"] }, createdAt: { gte: since } },
    orderBy: { createdAt: "asc" },
  });
  const counts = { created: 0, updated: 0, skipped: 0 };
  for (const w of events) {
    if (w.event === "booking_created") {
      counts[await syncLaunch27Booking(w.body)]++;
      continue;
    }
    if (w.event === "booking_assigned") {
      await syncLaunch27Booking(w.body, { updateOnly: true });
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
