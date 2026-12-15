import { prisma } from "@/lib/db";

/**
 * Texts agents sent from Zoom Phone to Next Day leads (customer number = a lead's phone), for the
 * Dashboard. Agent = the CRM agent whose Zoom user sent it.
 */
export async function zoomTextsToLeads(since: Date, until: Date) {
  const sms = await prisma.smsLog.findMany({ where: { sentAt: { gte: since, lt: until }, customerNumber: { not: null } }, orderBy: { sentAt: "desc" } });
  if (!sms.length) return [];
  const phones = [...new Set(sms.map((s) => s.customerNumber!))];
  const leads = await prisma.lead.findMany({ where: { phone: { in: phones } }, select: { id: true, name: true, phone: true } });
  const leadBy = new Map(leads.map((l) => [l.phone!, l]));
  const agents = await prisma.agent.findMany({ where: { zoomExtId: { not: null } }, select: { id: true, name: true, zoomExtId: true } });
  const agentBy = new Map(agents.map((a) => [a.zoomExtId!, a]));
  return sms.flatMap((s) => {
    const lead = leadBy.get(s.customerNumber!);
    if (!lead) return [];
    const agent = (s.ownerId && agentBy.get(s.ownerId)) || null;
    return [{ id: s.id, sentAt: s.sentAt, to: s.customerNumber!, lead, agent, senderName: s.ownerName }];
  });
}
