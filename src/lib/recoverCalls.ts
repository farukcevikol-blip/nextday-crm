/**
 * Calls the CRM never got because it was down (Dec 31, 2026: the database stopped for a morning).
 * Zoom repeats a failed webhook only 3 times, so older ones are read back from Zoom's call
 * history and stored exactly like the webhook would: same Next Day rules, same leads, same
 * existing-customer check. Agents' own-line calls and recordings are not read back.
 */
import { prisma } from "./db";
import { addDays, todayEastern } from "./calendar";
import { zoomCallUsers, zoomUserCallEvents } from "./callReport";
import { ingestZoomCall } from "./ingest";
import { parseZoomCallEvent, type ParsedCall } from "./zoom";

/** Zoom may still be about to send the webhook of a call this recent. */
const TOO_NEW_MS = 30 * 60_000;

export interface StoredCall {
  zoomCallId: string;
  callId: string | null;
  agentId: string | null;
  answered: boolean;
}

/**
 * Next Day calls that are not stored yet, oldest first. A call counts as stored by its Zoom id,
 * or by the same phone call + agent + outcome, in case the history gives a leg another id.
 */
export function pickMissedCalls(calls: ParsedCall[], stored: StoredCall[], agentByZoomId: Map<string, string>, now = Date.now()): ParsedCall[] {
  const ids = new Set(stored.map((c) => c.zoomCallId));
  const key = (callId: string, agentId: string | null | undefined, answered: boolean) => `${callId}|${agentId ?? ""}|${answered}`;
  const legs = new Set(stored.filter((c) => c.callId).map((c) => key(c.callId!, c.agentId, c.answered)));
  const out: ParsedCall[] = [];
  for (const c of [...calls].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    if (c.scope !== "ndc_new" && c.scope !== "ndc_outbound") continue;
    if (now - c.startedAt.getTime() < TOO_NEW_MS || ids.has(c.zoomCallId)) continue;
    if (c.callId && legs.has(key(c.callId, c.agentExtId ? agentByZoomId.get(c.agentExtId) : null, c.answered))) continue;
    ids.add(c.zoomCallId); // the same leg listed twice
    out.push(c);
  }
  return out;
}

/** add: false only counts them. Safe to run again: what is stored is skipped. */
export async function recoverMissedCalls({ add }: { add: boolean }) {
  const { getZoomToken } = await import("./zoomApi");
  const token = await getZoomToken();
  const today = todayEastern();
  const errors: string[] = [];
  const all: ParsedCall[] = [];
  for (const userId of (await zoomCallUsers()).all) {
    const { events, error } = await zoomUserCallEvents(token, userId, addDays(today, -2), today);
    all.push(...events.flatMap(parseZoomCallEvent));
    if (error) errors.push(error);
    if (errors.length >= 3) break;
  }
  const nextDay = all.filter((c) => c.scope === "ndc_new" || c.scope === "ndc_outbound");
  const stored = await prisma.call.findMany({
    where: { OR: [{ zoomCallId: { in: nextDay.map((c) => c.zoomCallId) } }, { callId: { in: nextDay.flatMap((c) => c.callId ?? []) } }] },
    select: { zoomCallId: true, callId: true, agentId: true, answered: true },
  });
  const agents = await prisma.agent.findMany({ where: { zoomExtId: { not: null } }, select: { id: true, zoomExtId: true } });
  let missed = pickMissedCalls(nextDay, stored, new Map(agents.map((a) => [a.zoomExtId!, a.id])));

  // Our calls to people who are not leads are left out on purpose (see ingestZoomCall): not missing.
  const phones = [...new Set(missed.flatMap((c) => c.customerNumber ?? []))];
  const leadPhones = new Set((await prisma.lead.findMany({ where: { phone: { in: phones } }, select: { phone: true } })).map((l) => l.phone));
  const callers = new Set(missed.filter((c) => c.scope === "ndc_new").map((c) => c.customerNumber));
  missed = missed.filter((c) => c.scope === "ndc_new" || leadPhones.has(c.customerNumber) || callers.has(c.customerNumber));

  let added = 0;
  const before = add ? await prisma.lead.count() : 0;
  if (add)
    for (const c of missed) {
      try {
        if (await ingestZoomCall(c)) added++;
      } catch (e) {
        errors.push(String(e).slice(0, 160));
      }
    }
  return {
    read: all.length,
    nextDay: nextDay.length,
    missing: missed.length,
    first: missed[0]?.startedAt ?? null,
    last: missed[missed.length - 1]?.startedAt ?? null,
    added,
    newLeads: add ? (await prisma.lead.count()) - before : 0,
    errors,
  };
}
