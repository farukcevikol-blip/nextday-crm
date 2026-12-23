import { prisma } from "./db";
import { launch27CustomerBefore, launch27Login } from "./launch27Api";

/** Same value as launch27Schedule's L27_SYNC (kept here to avoid a circular import). */
const L27_SYNC = "launch27";
const OPEN = ["NEW", "QUOTED", "FOLLOW_UP", "FOLLOW_UP_1", "FOLLOW_UP_2", "FOLLOW_UP_3", "NURTURE"] as const;
const LOOKBACK_DAYS = 30;
const EXISTING = { status: "EXISTING_CUSTOMER", source: "EXISTING" } as const;

/**
 * An existing customer booked in Launch27: a recent open lead with the same phone or email
 * is that customer calling back, not a new lead.
 */
export async function markExistingCustomerLead(c: { phone?: string | null; email?: string | null }, bookedAt: Date) {
  const or = [...(c.phone ? [{ phone: c.phone }] : []), ...(c.email ? [{ email: { equals: c.email, mode: "insensitive" as const } }] : [])];
  if (or.length === 0) return 0;
  const since = new Date(bookedAt.getTime() - LOOKBACK_DAYS * 864e5);
  const r = await prisma.lead.updateMany({
    where: { OR: or, status: { in: [...OPEN, "BOOKED"] }, createdAt: { gte: since, lte: new Date(bookedAt.getTime() + 864e5) } },
    data: { ...EXISTING, existingCheckedAt: new Date() },
  });
  return r.count;
}

/** Repair: existing customers' Launch27 bookings of the last 30 days → their open leads. */
export async function markExistingCustomerLeadsAll() {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 864e5);
  const bookings = await prisma.booking.findMany({
    where: { createdBy: L27_SYNC, createdAt: { gte: since }, status: { not: "CANCELLED" }, customerId: { not: null } },
    select: { createdAt: true, customer: { select: { phone: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  let leads = 0;
  for (const b of bookings) if (b.customer) leads += await markExistingCustomerLead(b.customer, b.createdAt);
  return { bookings: bookings.length, leads };
}

/**
 * Look up each lead's phone / email in Launch27. A booking made a day or more before the lead
 * came in means an existing customer: status Existing customer, source Existing.
 * Each lead is checked once (existingCheckedAt). `all` re-checks every lead.
 */
export async function checkLeadsAgainstLaunch27(opts: { deadlineMs?: number; all?: boolean; limit?: number } = {}) {
  const started = Date.now();
  const late = () => opts.deadlineMs != null && Date.now() - started > opts.deadlineMs;
  const leads = await prisma.lead.findMany({
    where: {
      status: { in: [...OPEN, "BOOKED", "RECURRING", "LOST"] },
      OR: [{ phone: { not: null } }, { email: { not: null } }],
      ...(opts.all ? {} : { existingCheckedAt: null }),
    },
    select: { id: true, phone: true, email: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: opts.limit ?? 2000,
  });
  const out = { checked: 0, existing: 0, left: 0, errors: 0 };
  if (leads.length === 0) return out;
  const token = await launch27Login();
  for (const l of leads) {
    if (late()) break;
    try {
      const existing = await launch27CustomerBefore(token, l, l.createdAt);
      await prisma.lead.update({ where: { id: l.id }, data: { existingCheckedAt: new Date(), ...(existing ? EXISTING : {}) } });
      out.checked++;
      if (existing) out.existing++;
    } catch {
      out.errors++;
    }
  }
  out.left = leads.length - out.checked - out.errors;
  return out;
}
