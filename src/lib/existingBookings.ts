import { prisma } from "./db";
import { normalizeLaunch27Body, parseLaunch27Event } from "./launch27";
import { normalizeName, normalizePhone } from "./phone";
import { NDC } from "./zoom";

/** Company lines used for placeholder / reserve slots in Launch27 (not real customers). */
export const COMPANY_NUMBERS = new Set([
  ...NDC.numbers,
  ...(process.env.COMPANY_SLOT_NUMBERS ?? "+17035594555,+17039759099").split(",").map((x) => normalizePhone(x.trim())).filter((x): x is string => !!x),
]);

export type ExistingBooking = {
  id: string;
  at: Date;
  customer: string | null;
  phone: string | null;
  amount: number | null;
  serviceDate: string | null;
  createdBy: string | null;
  agentId: string | null;
  cancelled: boolean;
  /** Launch27 is_new_customer: the customer's first booking. */
  isNew: boolean;
  key?: string | null;
  rescheduled?: boolean;
  /** Staff pressed "Date change" for this booking. */
  marked?: boolean;
};

const HOUR = 36e5;
/** A cancel up to 3 days before the new booking (staff often cancel the evening before and
 *  rebook next morning) or up to 1 hour after it means the visit was only moved. */
const CANCEL_BEFORE = 72 * HOUR;
const CANCEL_AFTER = HOUR;

/**
 * Launch27 bookings the CRM did not store (no lead behind them), read from the webhook log.
 * isNew comes from Launch27's own is_new_customer flag: new customers count as new bookings
 * for the agent, the rest are existing-customer bookings.
 *
 * (Older note) Launch27 bookings for existing customers. The CRM does not store them (they are not leads),
 * but every Launch27 webhook is logged, so they are read from the log: booking_created events
 * whose booking is not a CRM (new-customer) booking. The agent comes from Launch27 "created by".
 */
export async function launch27OnlyBookings(since: Date, until: Date, opts: { includeMarked?: boolean } = {}): Promise<ExistingBooking[]> {
  const events = await prisma.webhookEvent.findMany({
    where: { source: "launch27", event: { in: ["booking_created", "booking_cancelled"] }, createdAt: { gte: new Date(since.getTime() - CANCEL_BEFORE) } },
    orderBy: { createdAt: "asc" },
  });
  const agents = await prisma.agent.findMany({ select: { id: true, name: true, launch27Name: true } });
  const agentFor = (by: string | null) => {
    if (!by) return null;
    const key = normalizeName(by);
    return agents.find((a) => (a.launch27Name && normalizeName(a.launch27Name) === key) || normalizeName(a.name) === key)?.id ?? null;
  };
  const created = new Map<string, ExistingBooking>();
  const cancelled = new Set<string>();
  // When a customer's date is changed, Launch27 cancels the old booking and creates a new one at
  // the same moment. A booking created within an hour of a cancellation for the same customer
  // is a date change, not a new booking.
  const cancelTimes: { key: string; at: number }[] = [];
  const keyOf = (phone: string | null, email: string | null, name: string | null | undefined) => phone ?? email ?? (name ? normalizeName(name) : null);
  for (const w of events) {
    const p = parseLaunch27Event(normalizeLaunch27Body(w.body, w.event));
    if (!p.ok) continue;
    const e = p.event;
    if (e.event === "booking_cancelled") {
      cancelled.add(e.id);
      const k = keyOf(e.customer_phone, e.customer_email, e.customer_name);
      if (k) cancelTimes.push({ key: k, at: w.createdAt.getTime() });
    }
    // "System" = Launch27 creating the next visit of a recurring booking, not an agent's booking.
    else if (/^system$/i.test(e.created_by ?? "")) continue;
    else if (e.customer_phone && COMPANY_NUMBERS.has(e.customer_phone)) continue;
    // Another visit of a plan the customer already has, or a date change (set by the direct read).
    else if ((w.body as Record<string, unknown> | null)?.repeat_visit === "true") continue;
    // The customer already had a recurring plan: a changed visit or an extra one-time cleaning is not counted.
    else if ((w.body as Record<string, unknown> | null)?.recurring_customer === "true") continue;
    else if (w.createdAt >= since && w.createdAt < until && !created.has(e.id)) {
      created.set(e.id, {
        id: e.id, at: w.createdAt, customer: e.customer_name ?? null, phone: e.customer_phone, amount: e.amount ?? null,
        serviceDate: e.service_date ?? null, createdBy: e.created_by, agentId: agentFor(e.created_by), cancelled: false,
        key: keyOf(e.customer_phone, e.customer_email, e.customer_name),
        isNew: String((w.body as Record<string, unknown> | null)?.is_new_customer ?? "").toLowerCase() === "true",
      });
    }
  }
  // Bookings the CRM stored belong to new customers (leads); the rest are existing customers.
  const ids = [...created.keys()];
  const crm = new Set((await prisma.booking.findMany({ where: { launch27Id: { in: ids }, leadId: { not: null } }, select: { launch27Id: true } })).map((b) => b.launch27Id));
  const marks = new Set((await prisma.rescheduleMark.findMany({ where: { launch27Id: { in: ids } } })).map((m) => m.launch27Id));
  return [...created.values()]
    .filter((b) => !crm.has(b.id))
    .map((b) => ({
      ...b,
      cancelled: cancelled.has(b.id),
      marked: marks.has(b.id),
      rescheduled: !!b.key && cancelTimes.some((c) => c.key === b.key && c.at - b.at.getTime() <= CANCEL_AFTER && b.at.getTime() - c.at <= CANCEL_BEFORE),
    }))
    .filter((b) => !b.rescheduled && (opts.includeMarked || !b.marked))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

export async function existingCustomerBookings(since: Date, until: Date, opts: { includeMarked?: boolean } = {}) {
  return (await launch27OnlyBookings(since, until, opts)).filter((b) => !b.isNew);
}
