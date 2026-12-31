import type { LeadStatus } from "@prisma/client";
import { prisma } from "./db";

const MERGEABLE: LeadStatus[] = ["NEW", "FOLLOW_UP", "FOLLOW_UP_1", "FOLLOW_UP_2", "FOLLOW_UP_3", "NURTURE"];

/**
 * The same person got two leads (e.g. one from an email, one from a call): put everything of
 * `fromId` on `toId` and remove `fromId`. Only for a lead with no phone of its own and no quote,
 * booking or portal request; anything else is left alone. Returns true when merged.
 */
export async function mergeBareLead(fromId: string, toId: string): Promise<boolean> {
  if (fromId === toId) return false;
  return prisma.$transaction(async (tx) => {
    const [from, to] = await Promise.all([
      tx.lead.findUnique({ where: { id: fromId }, include: { _count: { select: { quotes: true, bookings: true, requests: true } } } }),
      tx.lead.findUnique({ where: { id: toId } }),
    ]);
    if (!from || !to || from.phone || !MERGEABLE.includes(from.status)) return false;
    if (from._count.quotes || from._count.bookings || from._count.requests || from.launch27QuoteId) return false;
    const move = { where: { leadId: fromId }, data: { leadId: toId } };
    await tx.message.updateMany(move);
    await tx.call.updateMany(move);
    await tx.recording.updateMany(move);
    await tx.customer.updateMany(move);
    await tx.leadNote.updateMany(move);
    await tx.lead.delete({ where: { id: fromId } }); // first: name / email are taken over below, email is unique
    await tx.lead.update({
      where: { id: toId },
      data: {
        name: to.name ?? from.name,
        email: to.email ?? from.email,
        serviceType: to.serviceType ?? from.serviceType,
        // An agent picked by hand wins over one set by a call.
        agentId: from.agentLocked && !to.agentLocked ? from.agentId : (to.agentId ?? from.agentId),
        agentLocked: to.agentLocked || from.agentLocked,
        source: to.source === "OTHER" ? from.source : to.source,
        status: to.status === "NEW" ? from.status : to.status,
        smsOptOut: to.smsOptOut || from.smsOptOut,
        promoOptOut: to.promoOptOut || from.promoOptOut,
      },
    });
    return true;
  });
}

/**
 * The lead of a person known by phone and / or email. When the phone and the email are on two
 * different leads, they are the same person: the email-only lead is merged into the phone one.
 */
export async function findLeadByContact(phone: string | null | undefined, email: string | null | undefined) {
  const byPhone = phone ? await prisma.lead.findUnique({ where: { phone } }) : null;
  const byEmail = email ? await prisma.lead.findUnique({ where: { email } }) : null;
  if (byPhone && byEmail && byPhone.id !== byEmail.id && (await mergeBareLead(byEmail.id, byPhone.id))) {
    return prisma.lead.findUnique({ where: { id: byPhone.id } });
  }
  return byPhone ?? byEmail;
}
