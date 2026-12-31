import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { normalizeName } from "./phone";

/** The dashboard row and agent choice for customers who booked online themselves (user, Dec 31, 2026). */
export const SELF_BOOKING_ID = "self-booking";
/** Used as "created by" for such a booking, so it finds its agent row like any agent's booking (launch27Name). */
export const SELF_BOOKING = "Self booking";
/** For lists of people who work leads (Today, new quote). */
export const PEOPLE = { id: { not: SELF_BOOKING_ID } };

type Body = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const customerOf = (b: Body) => text(b.name) || text(b.customer_name) || [text(b.first_name), text(b.last_name)].filter(Boolean).join(" ");

/**
 * Which logged bookings (made before the CRM knew about self bookings) did customers make themselves?
 * Launch27 then names the customer as "created by". A name that also booked for other people is staff. Pure.
 */
export function selfBooked(events: { id: string; body: Body }[]): string[] {
  const bookedFor = new Map<string, Set<string>>();
  for (const { body } of events) {
    const by = normalizeName(text(body.created_by));
    if (by) bookedFor.set(by, (bookedFor.get(by) ?? new Set()).add(normalizeName(customerOf(body))));
  }
  return events
    .filter(({ body }) => {
      const by = normalizeName(text(body.created_by));
      const who = bookedFor.get(by);
      return !!by && who?.size === 1 && who.has(by);
    })
    .map((e) => e.id);
}

/**
 * Makes the "Self booking" row once, and with it corrects what is already logged: customers' own
 * online bookings go to it, and visits Launch27 made by itself (no "created by") stop counting as
 * new bookings. Runs with the Launch27 read, does nothing after the first time.
 */
export async function ensureSelfBooking(): Promise<{ self: number; auto: number } | null> {
  if (await prisma.agent.findUnique({ where: { id: SELF_BOOKING_ID }, select: { id: true } })) return null;
  const rows = await prisma.webhookEvent.findMany({ where: { source: "launch27", event: "booking_created" }, select: { id: true, body: true } });
  const events = rows.map((r) => ({ id: r.id, body: (r.body ?? {}) as Body }));
  const self = new Set(selfBooked(events));
  const auto = events.filter((e) => e.body.via === "launch27_api" && !text(e.body.created_by));
  return prisma.$transaction(
    async (tx) => {
      await tx.agent.create({ data: { id: SELF_BOOKING_ID, name: SELF_BOOKING, launch27Name: SELF_BOOKING } });
      const set = (id: string, body: Body) => tx.webhookEvent.update({ where: { id }, data: { body: body as Prisma.InputJsonValue } });
      const selfIds: string[] = [];
      for (const e of events) {
        if (!self.has(e.id)) continue;
        await set(e.id, { ...e.body, created_by: SELF_BOOKING });
        selfIds.push(String(e.body.id ?? e.body.booking_id ?? ""));
      }
      await tx.booking.updateMany({ where: { launch27Id: { in: selfIds } }, data: { agentId: SELF_BOOKING_ID } });
      await tx.lead.updateMany({ where: { agentId: null, bookings: { some: { launch27Id: { in: selfIds } } } }, data: { agentId: SELF_BOOKING_ID } });
      for (const e of auto) {
        await set(e.id, { ...e.body, auto_visit: "true", repeat_visit: "true", is_new_customer: "false" });
        const id = String(e.body.id ?? "");
        // Only when the lead keeps its real booking.
        await tx.booking.updateMany({
          where: { launch27Id: id, OR: [{ createdBy: null }, { createdBy: { not: "crm" } }], lead: { bookings: { some: { launch27Id: { notIn: auto.map((a) => String(a.body.id ?? "")) } } } } },
          data: { leadId: null },
        });
      }
      return { self: selfIds.length, auto: auto.length };
    },
    { timeout: 60_000 },
  );
}
