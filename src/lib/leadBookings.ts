import { reviveLead } from "./leadReset";
import { prisma } from "./db";
import { EXISTING_GAP_MS } from "./leadStatus";

/** Launch27 is_new_customer of a booking, from its logged booking_created record (null = unknown). */
export async function launch27NewCustomer(launch27Id: string): Promise<boolean | null> {
  const ev = await prisma.webhookEvent.findFirst({
    where: { source: "launch27", event: "booking_created", OR: [{ body: { path: ["id"], equals: launch27Id } }, { body: { path: ["id"], equals: Number(launch27Id) } }] },
    orderBy: { createdAt: "desc" },
    select: { body: true },
  });
  const v = String((ev?.body as Record<string, unknown> | null)?.is_new_customer ?? "").toLowerCase();
  return v === "true" ? true : v === "false" ? false : null;
}

const OPEN = ["NEW", "QUOTED", "FOLLOW_UP", "FOLLOW_UP_1", "FOLLOW_UP_2", "FOLLOW_UP_3", "LOST", "NURTURE"] as const;

/**
 * Agents often book the customer in Launch27 while still on the call, so the booking reaches
 * the CRM before the call (and its lead) does. Link such a Launch27 booking (same phone or email,
 * made from 2 hours before the lead on) to the lead and mark the lead BOOKED.
 * Older bookings belong to existing customers and are left alone.
 */
export async function linkLaunch27Booking(leadId: string): Promise<boolean> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead || !(OPEN as readonly string[]).includes(lead.status)) return false;
  const who = [...(lead.phone ? [{ phone: lead.phone }] : []), ...(lead.email ? [{ email: lead.email }] : [])];
  if (who.length === 0) return false;
  const booking = await prisma.booking.findFirst({
    where: {
      launch27Id: { not: null },
      leadId: null,
      status: { not: "CANCELLED" },
      createdAt: { gte: new Date(lead.createdAt.getTime() - EXISTING_GAP_MS) },
      customer: { OR: who },
    },
    orderBy: { createdAt: "asc" },
    include: { customer: true },
  });
  if (!booking) return false;
  // An existing Launch27 customer booking again is not this lead's new booking.
  if (booking.launch27Id && (await launch27NewCustomer(booking.launch27Id)) === false) return false;
  await reviveLead(lead.id, booking.createdAt);
  await prisma.booking.update({ where: { id: booking.id }, data: { leadId: lead.id, agentId: booking.agentId ?? lead.agentId } });
  await prisma.lead.update({
    where: { id: lead.id },
    data: {
      status: "BOOKED",
      bookedAt: lead.bookedAt ?? booking.createdAt,
      name: lead.name ?? booking.customer?.name ?? undefined,
      email: lead.email ?? booking.customer?.email ?? undefined,
    },
  });
  return true;
}

/** Check every lead that is not booked yet (the /debug button). */
export async function linkAllLaunch27Bookings() {
  const leads = await prisma.lead.findMany({ where: { status: { in: [...OPEN] } }, select: { id: true } });
  let linked = 0;
  for (const l of leads) {
    try {
      if (await linkLaunch27Booking(l.id)) linked++;
    } catch {
      // e.g. the customer's email belongs to another lead: leave this one as it is
    }
  }
  return { checked: leads.length, linked };
}
