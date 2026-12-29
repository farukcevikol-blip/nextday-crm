import { after } from "next/server";
import type { LeadSource, LeadStatus } from "@prisma/client";
import { prisma } from "./db";
import { launch27CustomerStatus, launch27Login, launch27RecurringClient } from "./launch27Api";
import { launch27NewCustomer } from "./leadBookings";
import { EXISTING_GAP_MS } from "./leadStatus";
import { phonesInText } from "./phone";

/** Same value as launch27Schedule's L27_SYNC (kept here to avoid a circular import). */
const L27_SYNC = "launch27";
const OPEN = ["NEW", "QUOTED", "FOLLOW_UP", "FOLLOW_UP_1", "FOLLOW_UP_2", "FOLLOW_UP_3", "NURTURE"] as const;
const LOOKBACK_DAYS = 30;
const EXISTING = { status: "EXISTING_CUSTOMER", source: "EXISTING" } as const;
type Row = { id: string; status: LeadStatus; source: LeadSource };
/** Mark a lead Existing customer, keeping its old status / source so it can be undone. */
const markExisting = (l: Row) =>
  prisma.lead.update({
    where: { id: l.id },
    data: { ...EXISTING, existingCheckedAt: new Date(), ...(l.status !== "EXISTING_CUSTOMER" ? { statusBeforeExisting: l.status, sourceBeforeExisting: l.source } : {}) },
  });

/**
 * An existing customer booked in Launch27: a recent open lead with the same phone or email
 * is that customer calling back, not a new lead.
 */
export async function markExistingCustomerLead(c: { phone?: string | null; email?: string | null }, bookedAt: Date) {
  const or = [...(c.phone ? [{ phone: c.phone }] : []), ...(c.email ? [{ email: { equals: c.email, mode: "insensitive" as const } }] : [])];
  if (or.length === 0) return 0;
  const since = new Date(bookedAt.getTime() - LOOKBACK_DAYS * 864e5);
  const leads = await prisma.lead.findMany({
    where: { OR: or, status: { in: [...OPEN, "BOOKED"] }, createdAt: { gte: since, lte: new Date(bookedAt.getTime() + 864e5) } },
    select: { id: true, status: true, source: true },
  });
  for (const l of leads) await markExisting(l);
  return leads.length;
}

/**
 * One person books, another one calls: e.g. a realtor books in Launch27 and the home owner's number
 * is only in the booking notes. An open lead whose phone is in the notes of a booking made within
 * 30 days of it is Booked. The booking is linked to the lead so it is counted once; when it already
 * belongs to another lead, or its customer is an existing one, the lead counts as an existing client.
 * `leadId`: check only this lead.
 */
export async function bookLeadsInBookingNotes(leadId?: string) {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 864e5);
  const leads = await prisma.lead.findMany({
    where: { ...(leadId ? { id: leadId } : {}), phone: { not: null }, status: { in: [...OPEN] }, createdAt: { gte: since }, bookings: { none: {} } },
    select: { id: true, phone: true, createdAt: true, agentId: true, status: true, source: true },
    orderBy: { createdAt: "asc" },
  });
  if (leads.length === 0) return 0;
  const bookings = await prisma.booking.findMany({
    where: { createdAt: { gte: new Date(since.getTime() - LOOKBACK_DAYS * 864e5) }, status: { not: "CANCELLED" }, OR: [{ notes: { not: null } }, { customerNotes: { not: null } }] },
    select: { id: true, launch27Id: true, leadId: true, agentId: true, createdAt: true, notes: true, customerNotes: true, customer: { select: { phone: true } } },
    orderBy: { createdAt: "desc" },
  });
  const byPhone = new Map<string, typeof bookings>(); // phone in the notes -> those bookings, newest first
  for (const b of bookings) {
    for (const p of phonesInText(`${b.notes ?? ""}\n${b.customerNotes ?? ""}`)) {
      if (p === b.customer?.phone) continue; // their own booking: linked to the lead elsewhere
      byPhone.set(p, [...(byPhone.get(p) ?? []), b]);
    }
  }
  let booked = 0;
  for (const l of leads) {
    const b = byPhone.get(l.phone!)?.find((x) => Math.abs(x.createdAt.getTime() - l.createdAt.getTime()) <= LOOKBACK_DAYS * 864e5);
    if (!b) continue;
    const link = !b.leadId && !(b.launch27Id && (await launch27NewCustomer(b.launch27Id)) === false);
    if (link) {
      await prisma.booking.update({ where: { id: b.id }, data: { leadId: l.id, agentId: b.agentId ?? l.agentId } });
      b.leadId = l.id;
      await prisma.lead.update({ where: { id: l.id }, data: { status: "BOOKED", bookedAt: b.createdAt, existingCheckedAt: new Date() } });
    } else await markExisting(l);
    booked++;
  }
  return booked;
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
 * Look up each lead's phone / email in Launch27. A booking made 2 hours or more before the lead
 * came in means an existing customer: status Existing customer, source Existing. If their last
 * cleaning was over 12 months ago they stay a lead.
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
    select: { id: true, phone: true, email: true, createdAt: true, status: true, source: true },
    orderBy: { createdAt: "desc" },
    take: opts.limit ?? 2000,
  });
  const out = { checked: 0, existing: 0, left: 0, errors: 0 };
  if (leads.length === 0) return out;
  const token = await launch27Login();
  for (const l of leads) {
    if (late()) break;
    try {
      const existing = (await launch27CustomerStatus(token, l, l.createdAt)) === "current";
      if (existing) await markExisting(l);
      else await prisma.lead.update({ where: { id: l.id }, data: { existingCheckedAt: new Date() } });
      out.checked++;
      if (existing) out.existing++;
    } catch {
      out.errors++;
    }
  }
  out.left = leads.length - out.checked - out.errors;
  return out;
}

/**
 * Existing customers who already had a recurring plan when they got in touch: flagged once, then
 * the Leads page does not list them. `leadId`: check only this lead.
 */
export async function markRecurringClients(opts: { deadlineMs?: number; leadId?: string } = {}) {
  const started = Date.now();
  const leads = await prisma.lead.findMany({
    where: { ...(opts.leadId ? { id: opts.leadId } : {}), status: "EXISTING_CUSTOMER", recurringClient: null, OR: [{ phone: { not: null } }, { email: { not: null } }] },
    select: { id: true, phone: true, email: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const out = { checked: 0, recurring: 0, errors: 0 };
  if (leads.length === 0) return out;
  const token = await launch27Login();
  for (const l of leads) {
    if (opts.deadlineMs != null && Date.now() - started > opts.deadlineMs) break;
    try {
      const recurringClient = await launch27RecurringClient(token, l, l.createdAt);
      await prisma.lead.update({ where: { id: l.id }, data: { recurringClient } });
      out.checked++;
      if (recurringClient) out.recurring++;
    } catch (e) {
      console.error("launch27 recurring client check", e); // tried again at the next read
      out.errors++;
    }
  }
  return out;
}

/**
 * Existing customers marked automatically whose last cleaning was over 12 months ago are leads again:
 * they get their old status and source back. Looks once at the rows a migration put up for a check
 * (existingCheckedAt null). One who has booked since then keeps the mark.
 */
export async function restoreReturningLeads(opts: { deadlineMs?: number } = {}) {
  const started = Date.now();
  const leads = await prisma.lead.findMany({
    where: { status: "EXISTING_CUSTOMER", source: "EXISTING", statusBeforeExisting: { not: null }, existingCheckedAt: null },
    select: { id: true, phone: true, email: true, createdAt: true, statusBeforeExisting: true, sourceBeforeExisting: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const out = { checked: 0, restored: 0, errors: 0 };
  if (leads.length === 0) return out;
  const token = await launch27Login();
  for (const l of leads) {
    if (opts.deadlineMs != null && Date.now() - started > opts.deadlineMs) break;
    try {
      const who = [...(l.phone ? [{ phone: l.phone }] : []), ...(l.email ? [{ email: { equals: l.email, mode: "insensitive" as const } }] : [])];
      const back =
        (await launch27CustomerStatus(token, l, l.createdAt)) === "returning" &&
        (await prisma.booking.count({ where: { status: { not: "CANCELLED" }, createdAt: { gte: new Date(l.createdAt.getTime() - EXISTING_GAP_MS) }, customer: { OR: who } } })) === 0;
      await prisma.lead.update({
        where: { id: l.id },
        data: {
          existingCheckedAt: new Date(),
          ...(back
            ? { status: l.statusBeforeExisting!, source: l.sourceBeforeExisting ?? "OTHER", statusBeforeExisting: null, sourceBeforeExisting: null, recurringClient: null }
            : {}),
        },
      });
      out.checked++;
      if (back) out.restored++;
    } catch (e) {
      console.error("launch27 returning lead check", e); // tried again at the next read
      out.errors++;
    }
  }
  return out;
}

/** Check one lead now. Returns true when it is an existing Launch27 customer. */
export async function checkLeadNow(leadId: string) {
  const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true, phone: true, email: true, createdAt: true, status: true, source: true, existingCheckedAt: true } });
  if (!l || l.existingCheckedAt || !(l.phone || l.email)) return false;
  if (await bookLeadsInBookingNotes(l.id)) return false;
  const token = await launch27Login();
  const existing = (await launch27CustomerStatus(token, l, l.createdAt)) === "current";
  if (existing && l.status !== "SPAM") {
    await markExisting(l);
    await markRecurringClients({ leadId: l.id });
  } else await prisma.lead.update({ where: { id: leadId }, data: { existingCheckedAt: new Date() } });
  return existing;
}

/**
 * Right after a new lead is made (call ring, email): look it up in Launch27 once the webhook has
 * answered, so an existing customer who picked "new client" leaves Leads within seconds.
 * Outside a request (cron, tests) the 15-minute check picks it up instead.
 */
export function checkLeadSoon(leadId: string) {
  if (!process.env.LAUNCH27_EMAIL || !process.env.LAUNCH27_PASSWORD) return;
  try {
    after(async () => {
      try {
        await checkLeadNow(leadId);
      } catch (e) {
        console.error("launch27 existing check", e);
      }
    });
  } catch {
    // not inside a request
  }
}

/**
 * Re-check every Existing customer lead with the current rule and give back the old status to
 * the ones that are not. Dec 23, 2026: the first run counted Launch27's forecasted recurring
 * visits (created_at 0001-01-01) as old bookings and kept no old status; for those the status is
 * rebuilt: booked (Recurring if a recurring frequency) → Booked, a quote → Quoted, else New.
 */
export async function recheckExistingLeads(opts: { deadlineMs?: number } = {}) {
  const started = Date.now();
  const leads = await prisma.lead.findMany({
    where: { status: "EXISTING_CUSTOMER" },
    select: {
      id: true, phone: true, email: true, createdAt: true, bookedAt: true, frequency: true,
      statusBeforeExisting: true, sourceBeforeExisting: true,
      _count: { select: { bookings: { where: { status: { not: "CANCELLED" } } }, quotes: true } },
    },
  });
  const out = { checked: 0, restored: 0, stillExisting: 0, left: 0 };
  if (leads.length === 0) return out;
  const token = await launch27Login();
  for (const l of leads) {
    if (opts.deadlineMs != null && Date.now() - started > opts.deadlineMs) break;
    out.checked++;
    if ((await launch27CustomerStatus(token, l, l.createdAt)) === "current") {
      out.stillExisting++;
      continue;
    }
    const booked = l._count.bookings > 0 || !!l.bookedAt;
    const rebuilt: LeadStatus = booked ? (l.frequency && l.frequency !== "ONE_TIME" ? "RECURRING" : "BOOKED") : l._count.quotes > 0 ? "QUOTED" : "NEW";
    await prisma.lead.update({
      where: { id: l.id },
      data: {
        status: l.statusBeforeExisting ?? rebuilt,
        source: l.sourceBeforeExisting ?? "OTHER",
        statusBeforeExisting: null,
        sourceBeforeExisting: null,
        recurringClient: null,
        existingCheckedAt: new Date(),
      },
    });
    out.restored++;
  }
  out.left = leads.length - out.checked;
  return out;
}
