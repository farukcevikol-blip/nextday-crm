import { normalizePhone } from "./phone";
import { todayEastern } from "./calendar";

export type CallRow = {
  zoomCallId: string;
  callId: string | null;
  answered: boolean;
  direction: string;
  fromNumber: string | null;
  toNumber: string | null;
  startedAt: Date;
  leadId: string | null;
  agentId?: string | null;
};

export type MissedCall = {
  key: string;
  startedAt: Date;
  day: string; // YYYY-MM-DD, Eastern time
  fromNumber: string | null;
  leadId: string | null;
  /** First later contact with the same number: an outbound call or an answered inbound call. */
  calledBackAt: Date | null;
  /** Agent who made that call back, when Zoom told us. */
  calledBackBy: string | null;
  /** Zoom call_id of the call back (to find its recording). */
  calledBackCallId: string | null;
};

/**
 * A queue call rings every agent, so Zoom sends one row per agent leg. Legs that share a call_id are one call;
 * the call is missed when it is inbound and no leg was answered.
 */
export function missedCalls(calls: CallRow[]): MissedCall[] {
  const groups = new Map<string, CallRow[]>();
  for (const c of calls) {
    if (c.direction !== "inbound") continue;
    const k = c.callId ?? c.zoomCallId;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  // Contacts that count as handling the caller later.
  const contacts = calls
    .filter((c) => c.direction === "outbound" || c.answered)
    .map((c) => ({ phone: normalizePhone(c.direction === "outbound" ? c.toNumber : c.fromNumber), at: c.startedAt, agentId: c.agentId ?? null, callId: c.callId ?? c.zoomCallId }))
    .filter((c) => c.phone)
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const out: MissedCall[] = [];
  for (const [key, legs] of groups) {
    if (legs.some((l) => l.answered)) continue;
    const startedAt = new Date(Math.min(...legs.map((l) => l.startedAt.getTime())));
    const fromNumber = legs.find((l) => l.fromNumber)?.fromNumber ?? null;
    const phone = normalizePhone(fromNumber);
    const back = phone ? contacts.find((c) => c.phone === phone && c.at > startedAt) : undefined;
    out.push({
      key,
      startedAt,
      day: todayEastern(startedAt),
      fromNumber,
      leadId: legs.find((l) => l.leadId)?.leadId ?? null,
      calledBackAt: back?.at ?? null,
      calledBackBy: back?.agentId ?? null,
      calledBackCallId: back?.callId ?? null,
    });
  }
  return out.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
}

/** One caller's missed calls: the newest one, plus the times of all of them (newest first). */
export type MissedCaller = MissedCall & { times: Date[] };

/**
 * One row per phone number, newest missed call first. The call-back shown is the one after the newest
 * missed call, so someone who called again after our call back is "not called back" again.
 * Calls with no caller number stay separate.
 */
export function missedByCaller(missed: MissedCall[]): MissedCaller[] {
  const callers = new Map<string, MissedCaller>();
  for (const m of [...missed].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())) {
    const k = normalizePhone(m.fromNumber) ?? m.key;
    const c = callers.get(k);
    if (!c) callers.set(k, { ...m, times: [m.startedAt] });
    else {
      c.times.push(m.startedAt);
      c.leadId ??= m.leadId;
    }
  }
  return [...callers.values()];
}

export type MissedDay = { day: string; missed: number; callers: number; notCalledBack: number };

/** Missed calls per Eastern day, newest first. Callers = distinct numbers. */
export function missedByDay(missed: MissedCall[]): MissedDay[] {
  const days = new Map<string, MissedCall[]>();
  for (const m of missed) days.set(m.day, [...(days.get(m.day) ?? []), m]);
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, list]) => ({
      day,
      missed: list.length,
      callers: new Set(list.map((m) => normalizePhone(m.fromNumber) ?? m.key)).size,
      notCalledBack: list.filter((m) => !m.calledBackAt).length,
    }));
}

/** How many different customers called, counting each one once per Eastern day. No number = counted on its own. */
export function callersPerDay(calls: { key: string; phone: string | null; startedAt: Date }[]): number {
  return new Set(calls.map((c) => `${todayEastern(c.startedAt)}|${normalizePhone(c.phone) ?? c.key}`)).size;
}
