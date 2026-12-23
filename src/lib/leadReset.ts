import type { LeadStatus } from "@prisma/client";
import { prisma } from "./db";

/**
 * "Start Leads fresh": leads created before this moment are hidden from Leads and Today, and
 * the whole dashboard (and its drill-down lists) counts from this moment. Nothing is deleted; /debug turns it off and on. Null = off.
 */
export async function leadsSince(): Promise<Date | null> {
  const r = await prisma.leadReset.findUnique({ where: { id: "default" } });
  return r?.active ? r.since : null;
}

/** The later of a period's start and the reset. */
export const laterOf = (since: Date, reset: Date | null) => (reset && reset > since ? reset : since);

/** Already customers, or not customers at all: getting in touch again does not make them a new lead. */
const STAY_HIDDEN: LeadStatus[] = ["BOOKED", "RECURRING", "EXISTING_CUSTOMER", "SPAM"];

/** Should a hidden lead come back as a new one after contact at `at`? (pure) */
export const comesBack = (lead: { createdAt: Date; status: LeadStatus }, at: Date, reset: Date | null) =>
  !!reset && lead.createdAt < reset && at >= reset && !STAY_HIDDEN.includes(lead.status);

/**
 * A hidden lead who gets in touch again after the reset (call, email, text, quote, first booking)
 * is a new lead from that moment, and is checked against Launch27 again.
 */
export async function reviveLead(leadId: string, at: Date = new Date()): Promise<boolean> {
  const reset = await leadsSince();
  if (!reset) return false;
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { createdAt: true, firstCreatedAt: true, status: true } });
  if (!lead || !comesBack(lead, at, reset)) return false;
  await prisma.lead.update({
    where: { id: leadId },
    data: {
      createdAt: at,
      firstCreatedAt: lead.firstCreatedAt ?? lead.createdAt,
      existingCheckedAt: null,
      ...(lead.status === "LOST" ? { status: "NEW", lostReason: null } : {}),
    },
  });
  const { checkLeadSoon } = await import("./existingLeads");
  checkLeadSoon(leadId);
  return true;
}
