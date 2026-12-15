/**
 * Reports ("Raporlama"): every Zoom call of every company (Fast Maid, Next Day, Noble, ...),
 * per agent, day, company and line. Stored in CallLeg/PhoneLine only, so it never creates leads
 * and never changes the dashboard or lead logic (those keep using Call, see ingest.ts).
 */
import { prisma } from "./db";
import { normalizePhone } from "./phone";
import { NDC, ZOOM_CALL_EVENTS, callDuration, isAnswered } from "./zoom";

type Rec = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

export interface LegInput {
  id: string;
  callId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  direction: "inbound" | "outbound";
  answered: boolean;
  durationSec: number;
  result: string | null;
  startedAt: Date;
  lineKey: string;
  lineName: string | null;
  customerNumber: string | null;
}

/** A real outside phone number (not an extension like "821"). */
const external = (v: unknown) => {
  const s = str(v);
  return s && s.replace(/\D/g, "").length >= 10 ? normalizePhone(s) : null;
};

/**
 * Which company line a leg belongs to.
 * Inbound: the call queue it came through (e.g. "Fast Maid New / 806"), else the number dialed
 * (an agent's direct line or a main number). Outbound: the caller ID number used, else the queue/line.
 * A call between two extensions is "internal" and left out of the report.
 */
export function legLine(r: Rec, direction: "inbound" | "outbound", ownerName: string | null): { key: string; name: string | null } {
  const queue = (ext: unknown, name: unknown) => {
    const e = str(ext);
    const n = str(name);
    if (!e && !n) return null;
    return { key: `q:${e ?? n!.toLowerCase()}`, name: n && e ? `${n} (${e})` : (n ?? e) };
  };
  const op = queue(r.operator_ext_number, r.operator_name);
  const handlerIsOwner = ownerName && str(r.handler_name)?.toLowerCase() === ownerName.toLowerCase();
  const handler = handlerIsOwner ? null : queue(r.handler_ext_number, r.handler_name);
  if (direction === "inbound") {
    if (!external(r.caller_number ?? r.caller_did_number)) return { key: "internal", name: "Internal" };
    const q = op ?? handler;
    if (q) return q;
    const did = external(r.callee_did_number ?? r.callee_number);
    return did ? { key: `n:${did}`, name: did } : { key: "internal", name: "Internal" };
  }
  if (!external(r.callee_number ?? r.callee_did_number)) return { key: "internal", name: "Internal" };
  const did = external(r.caller_did_number ?? r.caller_number);
  if (did) return { key: `n:${did}`, name: did };
  return op ?? handler ?? { key: "internal", name: "Internal" };
}

/** Parse every leg (all companies) out of a Zoom call history webhook. */
export function parseCallLegs(body: Rec): LegInput[] {
  if (!ZOOM_CALL_EVENTS.has(String(body.event ?? ""))) return [];
  const object = ((body.payload as Rec | undefined)?.object ?? {}) as Rec;
  const list =
    (Array.isArray(object.call_logs) && (object.call_logs as Rec[])) ||
    (Array.isArray(object.call_history) && (object.call_history as Rec[])) ||
    [object];
  const ownerId = str(object.user_id) ?? str(object.extension_id);
  const ev = String(body.event ?? "");
  const out: LegInput[] = [];
  for (const r of list) {
    const id = str(r.id) ?? str(r.call_id);
    const start = str(r.start_time) ?? str(r.date_time);
    if (!id || !start) continue;
    const direction = r.direction === "outbound" ? "outbound" : "inbound";
    const ownerIsCallee = ev.includes("callee") || (!ev.includes("caller") && direction === "inbound");
    const ownerName = str(object.user_name) ?? (ownerIsCallee ? str(r.callee_name) : str(r.caller_name));
    const result = str(r.call_result) ?? str(r.result);
    const answered = isAnswered(callDuration(r, false), result);
    const line = legLine(r, direction, ownerName);
    out.push({
      id,
      callId: str(r.call_id),
      ownerId: ownerId ?? (ownerIsCallee ? str(r.callee_ext_id) : str(r.caller_ext_id)),
      ownerName,
      direction,
      answered,
      durationSec: answered ? callDuration(r, true) : 0,
      result,
      startedAt: new Date(start),
      lineKey: line.key,
      lineName: line.name,
      customerNumber: direction === "inbound" ? external(r.caller_number ?? r.caller_did_number) : external(r.callee_number ?? r.callee_did_number),
    });
  }
  return out;
}

export const COMPANIES = ["Next Day Cleaning", "Fast Maid", "Noble", "Shiny"];
export const KINDS: [string, string][] = [
  ["new", "New customers"],
  ["existing", "Existing customers"],
  ["general", "Main line"],
  ["direct", "Agent direct line"],
  ["ignore", "Don't count"],
];

/** First guess for a newly seen line, from its queue name or number. The user can change it on /reports/lines. */
export function guessLine(key: string, name: string | null): { company: string | null; kind: string | null } {
  if (key === "internal") return { company: null, kind: "ignore" };
  const n = (name ?? "").toLowerCase();
  if (key.startsWith("n:")) {
    if (NDC.numbers.includes(key.slice(2))) return { company: "Next Day Cleaning", kind: "general" };
    return { company: null, kind: "direct" };
  }
  const company =
    /next ?day/.test(n) ? "Next Day Cleaning" : /fast ?maid/.test(n) ? "Fast Maid" : /noble/.test(n) ? "Noble" : /shiny/.test(n) ? "Shiny" : null;
  const kind = /exist|current|old/.test(n) ? "existing" : /\bnew\b/.test(n) ? "new" : "general";
  return { company, kind };
}

async function ensureLines(legs: LegInput[]) {
  const seen = new Map(legs.map((l) => [l.lineKey, l.lineName]));
  const have = new Set((await prisma.phoneLine.findMany({ where: { key: { in: [...seen.keys()] } }, select: { key: true } })).map((x) => x.key));
  const fresh = [...seen].filter(([k]) => !have.has(k)).map(([key, name]) => ({ key, name, ...guessLine(key, name) }));
  if (fresh.length) await prisma.phoneLine.createMany({ data: fresh, skipDuplicates: true });
}

async function saveLegs(legs: LegInput[]) {
  if (!legs.length) return;
  await ensureLines(legs);
  for (const l of legs) {
    const { id, ...data } = l;
    await prisma.callLeg.upsert({ where: { id }, update: data, create: l });
  }
}

/** Called from the Zoom webhook. Never throws, so the CRM's own call handling is unaffected. */
export async function recordCallLegs(body: Rec) {
  try {
    await saveLegs(parseCallLegs(body));
  } catch (e) {
    console.error("call report: could not store legs", e);
  }
}

/** Load all past calls from the stored Zoom webhooks (read only; changes no leads or CRM calls). */
export async function backfillCallLegs() {
  let legs = 0;
  let cursor: string | undefined;
  for (;;) {
    const events = await prisma.webhookEvent.findMany({
      where: { source: "zoom", event: { in: [...ZOOM_CALL_EVENTS] } },
      orderBy: { id: "asc" },
      take: 300,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!events.length) break;
    const batch = events.flatMap((e) => parseCallLegs(e.body as Rec));
    const known = new Set((await prisma.callLeg.findMany({ where: { id: { in: batch.map((l) => l.id) } }, select: { id: true } })).map((x) => x.id));
    const fresh = batch.filter((l) => !known.has(l.id));
    if (fresh.length) {
      await ensureLines(fresh);
      await prisma.callLeg.createMany({ data: fresh, skipDuplicates: true });
    }
    legs += fresh.length;
    cursor = events[events.length - 1].id;
  }
  return legs;
}

// ---------- report ----------

export interface Totals {
  inCalls: number;
  inSec: number;
  outCalls: number;
  outConnected: number;
  outSec: number;
  missed: number;
}
export const zero = (): Totals => ({ inCalls: 0, inSec: 0, outCalls: 0, outConnected: 0, outSec: 0, missed: 0 });
export const calls = (t: Totals) => t.inCalls + t.outCalls;
export const talkSec = (t: Totals) => t.inSec + t.outSec;

export interface ReportLeg {
  id: string;
  callId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  direction: string;
  answered: boolean;
  durationSec: number;
  startedAt: Date;
  lineKey: string;
  customerNumber?: string | null;
}

export interface LineInfo {
  company: string | null;
  kind: string | null;
}

export const kindLabel = (k: string | null) => KINDS.find(([v]) => v === k)?.[1] ?? "Not set";

/** Which company and customer type a phone number belongs to, learned from calls that came in through a queue. */
export type CustomerMap = Map<string, LineInfo>;

/**
 * Label of the company+line group a leg counts under, e.g. "Fast Maid · New customers".
 * Calls on a main line or an agent's direct line take the company and new/existing type of the
 * customer's number when it called in before through a company's New/Existing queue.
 */
export function groupOf(leg: ReportLeg & { customerNumber?: string | null }, line: LineInfo | undefined, directNdc: Set<string>, customers: CustomerMap = new Map()): string | null {
  if (!line || line.kind === "ignore") return null;
  if (line.kind === "new" || line.kind === "existing") return `${line.company ?? "Company not set"} · ${kindLabel(line.kind)}`;
  const cust = leg.customerNumber ? customers.get(leg.customerNumber) : undefined;
  const company = line.company ?? (leg.callId && directNdc.has(leg.callId) ? "Next Day Cleaning" : null) ?? cust?.company ?? null;
  if (!company) return "Direct line (company unknown)";
  if (cust && cust.company === company) return `${company} · ${kindLabel(cust.kind)}`;
  return `${company} · ${kindLabel(line.kind)}`;
}

export const easternDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * Count calls and talk time. One phone call = one count per agent (several legs of the same call
 * for the same agent are merged). Incoming = answered by the agent; missed = rang the agent but
 * they did not answer; outgoing = every call they dialed (connected = the other side picked up).
 */
export function aggregate(legs: ReportLeg[], lines: Map<string, LineInfo>, directNdc: Set<string>, customers: CustomerMap = new Map()) {
  type Merged = { leg: ReportLeg; group: string; answered: boolean; sec: number };
  const merged = new Map<string, Merged>();
  for (const leg of legs) {
    const group = groupOf(leg, lines.get(leg.lineKey), directNdc, customers);
    if (!group) continue;
    const k = `${leg.ownerId ?? leg.ownerName}|${leg.callId ?? leg.id}|${leg.direction}`;
    const m = merged.get(k);
    if (!m) merged.set(k, { leg, group, answered: leg.answered, sec: leg.durationSec });
    else {
      m.answered ||= leg.answered;
      m.sec = Math.max(m.sec, leg.durationSec);
    }
  }
  const byAgent = new Map<string, Totals>();
  const byGroup = new Map<string, Totals>();
  const byAgentGroup = new Map<string, Totals>(); // agent|group
  const byDayAgent = new Map<string, Totals>(); // day|agent
  const byDay = new Map<string, Totals>();
  const byDayAgentGroup = new Map<string, Totals>(); // day|agent|group
  const total = zero();
  const add = (map: Map<string, Totals>, key: string, m: Merged) => {
    if (!map.has(key)) map.set(key, zero());
    bump(map.get(key)!, m);
  };
  const bump = (t: Totals, m: Merged) => {
    if (m.leg.direction === "outbound") {
      t.outCalls++;
      if (m.answered) t.outConnected++;
      t.outSec += m.sec;
    } else if (m.answered) {
      t.inCalls++;
      t.inSec += m.sec;
    } else t.missed++;
  };
  for (const m of merged.values()) {
    const agent = m.leg.ownerId ?? m.leg.ownerName ?? "?";
    const day = easternDay(m.leg.startedAt);
    bump(total, m);
    add(byAgent, agent, m);
    add(byGroup, m.group, m);
    add(byAgentGroup, `${agent}|${m.group}`, m);
    add(byDayAgent, `${day}|${agent}`, m);
    add(byDay, day, m);
    add(byDayAgentGroup, `${day}|${agent}|${m.group}`, m);
  }
  return { total, byAgent, byGroup, byAgentGroup, byDayAgent, byDay, byDayAgentGroup, merged: [...merged.values()] };
}

/** Load legs, line settings and agent names for a period. */
export async function loadReport(since: Date, until: Date, ownerId?: string) {
  const legs = await prisma.callLeg.findMany({
    where: { startedAt: { gte: since, lt: until }, ...(ownerId ? { ownerId } : {}) },
    orderBy: { startedAt: "desc" },
  });
  const lineRows = await prisma.phoneLine.findMany();
  const lines = new Map(lineRows.map((l) => [l.key, { company: l.company, kind: l.kind, name: l.name }]));
  const callIds = [...new Set(legs.filter((l) => lines.get(l.lineKey)?.kind === "direct" && l.callId).map((l) => l.callId!))];
  const directNdc = new Set(
    callIds.length
      ? (await prisma.zoomPending.findMany({ where: { callId: { in: callIds }, status: "matched" }, select: { callId: true } })).map((p) => p.callId)
      : [],
  );
  const customers = await customerMap(lines);
  const agents = await prisma.agent.findMany({ where: { zoomExtId: { not: null } }, select: { name: true, zoomExtId: true } });
  const crmName = new Map(agents.map((a) => [a.zoomExtId!, a.name]));
  const names = new Map<string, string>();
  for (const l of legs) {
    const k = l.ownerId ?? l.ownerName ?? "?";
    if (!names.has(k)) names.set(k, (l.ownerId && crmName.get(l.ownerId)) || l.ownerName || "Unknown");
  }
  return { legs, lines, directNdc, names, agg: aggregate(legs, lines, directNdc, customers) };
}

/** Phone number -> company + new/existing, from queue calls (latest wins), then Next Day leads/customers. */
async function customerMap(lines: Map<string, LineInfo>): Promise<CustomerMap> {
  const map: CustomerMap = new Map();
  const queueKeys = [...lines].filter(([, l]) => l.company && (l.kind === "new" || l.kind === "existing")).map(([k]) => k);
  if (queueKeys.length) {
    const rows = await prisma.callLeg.findMany({
      where: { direction: "inbound", lineKey: { in: queueKeys }, customerNumber: { not: null } },
      select: { customerNumber: true, lineKey: true },
      orderBy: { startedAt: "asc" },
    });
    for (const r of rows) {
      const l = lines.get(r.lineKey)!;
      map.set(r.customerNumber!, { company: l.company, kind: l.kind });
    }
  }
  const leads = await prisma.lead.findMany({ where: { phone: { not: null } }, select: { phone: true } });
  for (const l of leads) if (!map.has(l.phone!)) map.set(l.phone!, { company: "Next Day Cleaning", kind: "new" });
  const custs = await prisma.customer.findMany({ where: { phone: { not: null } }, select: { phone: true } });
  for (const c of custs) {
    const m = map.get(c.phone!);
    if (!m || m.company === "Next Day Cleaning") map.set(c.phone!, { company: "Next Day Cleaning", kind: "existing" });
  }
  return map;
}
