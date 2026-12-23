import { prisma } from "./db";

/** Same value as launch27Schedule's L27_SYNC (kept here to avoid a circular import). */
const L27_SYNC = "launch27";

const OPEN = ["NEW", "QUOTED", "FOLLOW_UP", "FOLLOW_UP_1", "FOLLOW_UP_2", "FOLLOW_UP_3", "NURTURE"] as const;
const LOOKBACK_DAYS = 30;

/**
 * An existing customer booked in Launch27: a recent open lead with the same phone or email
 * is that customer calling back. Mark it Booked and its source Existing.
 */
export async function markExistingCustomerLead(c: { phone?: string | null; email?: string | null }, bookedAt: Date) {
  const or = [...(c.phone ? [{ phone: c.phone }] : []), ...(c.email ? [{ email: { equals: c.email, mode: "insensitive" as const } }] : [])];
  if (or.length === 0) return 0;
  const since = new Date(bookedAt.getTime() - LOOKBACK_DAYS * 864e5);
  const r = await prisma.lead.updateMany({
    where: { OR: or, status: { in: [...OPEN] }, createdAt: { gte: since, lte: new Date(bookedAt.getTime() + 864e5) } },
    data: { status: "BOOKED", bookedAt, source: "EXISTING" },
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
