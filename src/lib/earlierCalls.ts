import { prisma } from "./db";
import { findZoomAgent } from "./ingest";

const NDC = /next\s*day/i;

/**
 * A lead that reached the CRM late (e.g. a web-form email) may already have been called by an
 * agent. Those calls are in the Zoom call log (CallLeg) but were not put on any lead, because the
 * lead did not exist yet. Copy them onto the lead and give the lead to the agent who called.
 * Legs on another company's line are skipped.
 */
export async function linkEarlierCalls(leadId: string, days = 21): Promise<number> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead?.phone) return 0;
  const legs = await prisma.callLeg.findMany({
    where: { customerNumber: lead.phone, startedAt: { gte: new Date(Date.now() - days * 864e5) } },
    orderBy: { startedAt: "asc" },
  });
  if (!legs.length) return 0;
  const lines = new Map(
    (await prisma.phoneLine.findMany({ where: { key: { in: [...new Set(legs.map((l) => l.lineKey))] } } })).map((p) => [p.key, p]),
  );
  const stored = await prisma.call.findMany({
    where: { OR: [{ zoomCallId: { in: legs.map((l) => l.id) } }, { callId: { in: legs.map((l) => l.callId).filter((x): x is string => !!x) } }] },
    select: { zoomCallId: true, callId: true, direction: true },
  });
  const known = new Set(stored.map((c) => c.zoomCallId));
  // The same leg can come from the webhook and from the history sync with different ids.
  const sameCall = new Set(stored.map((c) => `${c.callId}|${c.direction}`));
  let added = 0;
  let agentId = lead.agentId;
  for (const l of legs) {
    if (known.has(l.id) || (l.callId && sameCall.has(`${l.callId}|${l.direction}`))) continue;
    const line = lines.get(l.lineKey);
    if (line?.kind === "ignore" || (line?.company && !NDC.test(line.company))) continue;
    const agent = await findZoomAgent({ agentExtId: l.ownerId, agentName: l.ownerName });
    await prisma.call.create({
      data: {
        zoomCallId: l.id,
        callId: l.callId,
        direction: l.direction,
        fromNumber: l.direction === "inbound" ? lead.phone : null,
        toNumber: l.direction === "outbound" ? lead.phone : null,
        startedAt: l.startedAt,
        answered: l.answered,
        durationSec: l.durationSec,
        result: l.result,
        agentId: agent?.id ?? null,
        leadId: lead.id,
      },
    });
    added++;
    if (!agentId && agent && (l.answered || l.direction === "outbound")) agentId = agent.id;
  }
  if (agentId && agentId !== lead.agentId) await prisma.lead.update({ where: { id: lead.id }, data: { agentId } });
  return added;
}

/** Every lead of the last `days` days: copy their earlier Zoom calls onto them. */
export async function linkEarlierCallsAll(days = 21): Promise<{ leads: number; calls: number }> {
  const leads = await prisma.lead.findMany({
    where: { phone: { not: null }, createdAt: { gte: new Date(Date.now() - days * 864e5) } },
    select: { id: true },
  });
  let calls = 0, touched = 0;
  for (const l of leads) {
    const n = await linkEarlierCalls(l.id, days);
    if (n) { calls += n; touched++; }
  }
  return { leads: touched, calls };
}
