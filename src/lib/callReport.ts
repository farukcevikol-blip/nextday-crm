import { addDays } from "./calendar";
/**
 * Reports ("Raporlama"): every Zoom call of every company (Fast Maid, Next Day, Noble, ...),
 * per agent, day, company and line. Stored in CallLeg/PhoneLine only, so it never creates leads
 * and never changes the dashboard or lead logic (those keep using Call, see ingest.ts).
 */
import { prisma } from "./db";
import { normalizePhone } from "./phone";
import { NDC, ZOOM_CALL_EVENTS, callDuration, isAnswered } from "./zoom";
import { parseZoomText, saveZoomText } from "./zoomTexts";

type Rec = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

export interface LegInput {
  id: string;
  callId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  ownerExt: string | null;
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
      ownerExt: ownerIsCallee ? str(r.callee_ext_number) : str(r.caller_ext_number),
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
      where: { source: "zoom", event: { in: [...ZOOM_CALL_EVENTS, ...ZOOM_SMS_EVENTS] } },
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
    for (const e of events) if (e.event && ZOOM_SMS_EVENTS.has(e.event)) await recordSms(e.body as Rec);
    cursor = events[events.length - 1].id;
  }
  return legs;
}

export const ZOOM_SMS_EVENTS = new Set(["phone.sms_sent"]);

export interface SmsInput {
  id: string;
  ownerId: string | null;
  ownerName: string | null;
  lineKey: string;
  customerNumber: string | null;
  sentAt: Date;
}

/** phone.sms_sent: who sent it (a queue member counts as themselves), from which number, to whom. */
export function parseSms(body: Rec): SmsInput | null {
  if (!ZOOM_SMS_EVENTS.has(String(body.event ?? ""))) return null;
  const o = ((body.payload as Rec | undefined)?.object ?? {}) as Rec;
  const owner = (o.owner ?? {}) as Rec;
  const sender = (o.sender ?? {}) as Rec;
  const to = (Array.isArray(o.to_members) ? (o.to_members as Rec[]) : [])[0] ?? {};
  const id = str(o.message_id);
  const at = str(o.date_time);
  const from = external(sender.phone_number);
  if (!id || !at || str(o.failure_reason)) return null;
  return {
    id,
    ownerId: str(owner.sms_sender_user_id) ?? str(sender.id) ?? (owner.type === "user" ? str(owner.id) : null),
    ownerName: str(sender.display_name),
    lineKey: from ? `n:${from}` : "internal",
    customerNumber: external(to.phone_number),
    sentAt: new Date(at),
  };
}

/** Called from the Zoom webhook for phone.sms_sent. Never throws. */
export async function recordSms(body: Rec) {
  try {
    const sms = parseSms(body);
    if (!sms) return;
    await prisma.phoneLine.createMany({ data: [{ key: sms.lineKey, name: sms.lineKey.slice(2) || null, ...guessLine(sms.lineKey, null) }], skipDuplicates: true });
    await prisma.smsLog.upsert({ where: { id: sms.id }, update: {}, create: sms });
  } catch (e) {
    console.error("call report: could not store sms", e);
  }
}

/**
 * Fill gaps from Zoom's own call history (webhooks can be missed). For every Zoom user seen in
 * calls, read GET /phone/users/{id}/call_history (S2S app scope phone:read:list_call_logs:admin)
 * and store each leg like a webhook would. Read only towards Zoom; changes no leads or CRM calls.
 */
/** Zoom's account call log (GET /phone/call_logs): every call once, incl. ones that never reached an agent. */
export async function syncZoomAccountCalls(fromDay: string, toDay: string) {
  const { getZoomToken } = await import("./zoomApi");
  const token = await getZoomToken();
  let next = "";
  let stored = 0;
  for (let page = 0; page < 100; page++) {
    const qs = new URLSearchParams({ from: fromDay, to: toDay, page_size: "300", type: "all", ...(next ? { next_page_token: next } : {}) });
    const res = await fetch(`https://api.zoom.us/v2/phone/call_logs?${qs}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 1500));
      page--;
      continue;
    }
    if (!res.ok) return { stored, error: `${res.status} ${(await res.text()).slice(0, 160)}` };
    const data = (await res.json()) as { call_logs?: Rec[]; next_page_token?: string };
    const rows = (data.call_logs ?? []).flatMap((r) => {
      const id = str(r.id);
      const at = str(r.date_time);
      const dir = str(r.direction);
      if (!id || !at || (dir !== "inbound" && dir !== "outbound")) return [];
      const num = external(dir === "inbound" ? (r.callee_did_number ?? r.callee_number) : r.caller_number);
      const name = str(dir === "inbound" ? r.callee_name : r.caller_name);
      const customerNumber = external(dir === "inbound" ? r.caller_number : r.callee_number);
      return [{ id, callId: str(r.call_id), direction: dir, lineKey: num ? `n:${num}` : "internal", customerNumber, result: str(r.result), durationSec: Number(r.duration) || 0, startedAt: new Date(at), name }];
    });
    const seen = new Map(rows.filter((r) => r.lineKey !== "internal").map((r) => [r.lineKey, r.name]));
    if (seen.size)
      await prisma.phoneLine.createMany({
        data: [...seen].map(([key, name]) => {
          // A company number has the company's name in Zoom (e.g. "NextDay New"); else it's an agent's direct line.
          const byName = guessLine("q:", name);
          return { key, name: name ?? key.slice(2), ...(byName.company ? byName : guessLine(key, name)) };
        }),
        skipDuplicates: true,
      });
    if (rows.length) {
      // Rows stored before customerNumber existed are replaced once.
      await prisma.zoomCall.deleteMany({ where: { id: { in: rows.map((r) => r.id) }, customerNumber: null } });
      await prisma.zoomCall.createMany({ data: rows.map(({ name: _n, ...r }) => r), skipDuplicates: true });
      stored += rows.length;
    }
    next = data.next_page_token ?? "";
    if (!next) break;
  }
  return { stored, error: null as string | null };
}

/** Zoom users whose calls are read: everyone seen in calls so far + the CRM's agents. */
export async function zoomCallUsers() {
  const owners = (await prisma.callLeg.findMany({ where: { ownerId: { not: null } }, distinct: ["ownerId"], select: { ownerId: true } })).map((o) => o.ownerId!);
  const agentIds = (await prisma.agent.findMany({ where: { zoomExtId: { not: null } }, select: { zoomExtId: true } })).map((a) => a.zoomExtId!);
  return { owners, all: [...new Set([...owners, ...agentIds])] };
}

/** One Zoom user's call history, each call shaped like the webhook Zoom would have sent for it. */
export async function zoomUserCallEvents(token: string, userId: string, fromDay: string, toDay: string) {
  const events: Rec[] = [];
  let next = "";
  for (let page = 0; page < 50; page++) {
    const qs = new URLSearchParams({ from: fromDay, to: toDay, page_size: "300", ...(next ? { next_page_token: next } : {}) });
    const res = await fetch(`https://api.zoom.us/v2/phone/users/${encodeURIComponent(userId)}/call_history?${qs}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return { events, error: `${res.status} ${(await res.text()).slice(0, 160)}` };
    const data = (await res.json()) as { call_logs?: Rec[]; call_elements?: Rec[]; next_page_token?: string };
    const logs: Rec[] = data.call_logs?.length ? data.call_logs : (data.call_elements ?? []).map((e) => ({ ...e, id: e.id ?? e.call_element_id }));
    for (const r of logs)
      events.push({
        event: r.direction === "outbound" ? "phone.caller_call_history_completed" : "phone.callee_call_history_completed",
        payload: { object: { user_id: userId, call_logs: [{ ...r, duration: r.duration ?? r.talk_time, call_result: r.call_result ?? r.result }] } },
      });
    next = data.next_page_token ?? "";
    if (!next) break;
  }
  return { events, error: null as string | null };
}

export async function syncZoomCallHistory(fromDay: string, toDay: string) {
  const { getZoomToken } = await import("./zoomApi");
  const token = await getZoomToken();
  const { owners, all } = await zoomCallUsers();
  let stored = 0;
  const errors: string[] = [];
  for (const userId of all) {
    const { events, error } = await zoomUserCallEvents(token, userId, fromDay, toDay);
    const legs = events.flatMap(parseCallLegs);
    await saveLegs(legs);
    stored += legs.length;
    if (error) errors.push(error);
    if (errors.length >= 3) break; // e.g. missing scope: stop early
  }
  const acct = await syncZoomAccountCalls(fromDay, addDays(toDay, 1)).catch((e) => ({ stored: 0, error: String(e) }));
  return { stored, users: owners.length, accountCalls: acct.stored, error: errors[0] ?? acct.error ?? null };
}

/**
 * Texts sent from Zoom Phone, read back from Zoom's SMS history (fills texts sent before the
 * "SMS sent" webhook was on, or that Zoom did not deliver). Needs S2S scopes
 * phone:read:list_sms_sessions:admin + phone:read:sms_session:admin. Never touches leads.
 */
export async function syncZoomSms(fromDay: string, toDay: string, budgetMs = 240_000) {
  const started = Date.now();
  const { getZoomToken } = await import("./zoomApi");
  const token = await getZoomToken();
  const get = async (path: string, qs: Record<string, string>) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`https://api.zoom.us/v2${path}?${new URLSearchParams(qs)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (res.status === 429 && attempt < 6) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt)); // Zoom per-second rate limit
        continue;
      }
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 160)}`);
      return (await res.json()) as Rec;
    }
  };
  /** Run `fn` over `items`, `n` at a time, until the time budget runs out. */
  const pool = async <T,>(items: T[], n: number, fn: (x: T) => Promise<void>) => {
    let i = 0;
    await Promise.all(Array.from({ length: n }, async () => {
      while (i < items.length && Date.now() - started < budgetMs) await fn(items[i++]);
    }));
  };
  const owners = await prisma.callLeg.findMany({ where: { ownerId: { not: null } }, distinct: ["ownerId"], select: { ownerId: true, ownerName: true } });
  const agentIds = (await prisma.agent.findMany({ where: { zoomExtId: { not: null } }, select: { zoomExtId: true } })).map((a) => a.zoomExtId!);
  const users = [...new Set([...owners.map((o) => o.ownerId!), ...agentIds])];
  const idByName = new Map(owners.filter((o) => o.ownerName).map((o) => [o.ownerName!.toLowerCase(), o.ownerId!]));
  const range = { from: fromDay, to: toDay };
  const errors: string[] = [];
  const sessions = new Map<string, string>(); // session id -> user it was listed under
  await pool(users, 2, async (userId) => {
    let next = "";
    try {
      for (let page = 0; page < 40; page++) {
        const data = await get(`/phone/users/${encodeURIComponent(userId)}/sms/sessions`, { ...range, page_size: "50", ...(next ? { next_page_token: next } : {}) });
        for (const s of (data.sms_sessions as Rec[] | undefined) ?? []) if (str(s.session_id) && !sessions.has(String(s.session_id))) sessions.set(String(s.session_id), userId);
        next = str(data.next_page_token) ?? "";
        if (!next) break;
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
  });
  let stored = 0;
  let done = 0;
  let already = 0;
  let conversation = 0; // texts newly added to lead/customer conversations
  let sample: Rec | null = null;
  await pool([...sessions], 3, async ([sessionId, userId]) => {
    let next = "";
    try {
      for (let page = 0; page < 20; page++) {
        const data = await get(`/phone/sms/sessions/${encodeURIComponent(sessionId)}`, { ...range, page_size: "100", ...(next ? { next_page_token: next } : {}) });
        const hist = (data.sms_histories as Rec[] | undefined) ?? [];
        if (!sample) sample = { keys: Object.keys(data), count: hist.length, first: hist[0] ? { direction: hist[0].direction, date_time: hist[0].date_time, sender: hist[0].sender, has_id: !!hist[0].message_id } : null };
        for (const h of hist) {
          const outgoing = ["out", "outbound"].includes(String(h.direction ?? "").toLowerCase());
          // Every text (both ways) also goes on the matching Next Day lead's / customer's Texts page.
          const text = parseZoomText(h, outgoing ? "out" : "in");
          if (text && (await saveZoomText(text))) conversation++;
          if (!outgoing) continue;
          const sender = (h.sender ?? {}) as Rec;
          const so = (sender.owner ?? {}) as Rec;
          const senderId = (so.type === "user" ? str(so.id) : null) ?? idByName.get(String(sender.display_name ?? "").toLowerCase()) ?? userId;
          const sms = parseSms({ event: "phone.sms_sent", payload: { object: { ...h, sender: { ...sender, id: undefined }, owner: { sms_sender_user_id: senderId } } } });
          if (!sms) continue;
          await prisma.phoneLine.createMany({ data: [{ key: sms.lineKey, name: sms.lineKey.slice(2) || null, ...guessLine(sms.lineKey, null) }], skipDuplicates: true });
          if (await prisma.smsLog.findUnique({ where: { id: sms.id }, select: { id: true } })) {
            already++; // already came in through the webhook
            continue;
          }
          await prisma.smsLog.create({ data: sms }).catch(() => undefined);
          stored++;
        }
        next = str(data.next_page_token) ?? "";
        if (!next) break;
      }
      done++;
    } catch (e) {
      errors.push((e as Error).message);
    }
  });
  return {
    stored,
    already,
    conversation,
    sessions: sessions.size,
    sessionsRead: done,
    finished: done === sessions.size,
    seconds: Math.round((Date.now() - started) / 1000),
    error: stored === 0 ? (errors[0] ?? null) : null,
    errors: errors.length,
    sample,
  };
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
 * Company and customer type a leg counts under. Calls on a main line or an agent's direct line
 * take the company and new/existing type of the customer's number when it called in before
 * through a company's New/Existing queue (or is a Next Day lead/customer).
 */
export function classify(
  leg: ReportLeg,
  line: LineInfo | undefined,
  directNdc: Set<string>,
  customers: CustomerMap = new Map(),
): { company: string; kind: string } | null {
  if (!line || line.kind === "ignore") return null;
  if (line.kind === "new" || line.kind === "existing") return { company: line.company ?? "Company not set", kind: line.kind };
  const cust = leg.customerNumber ? customers.get(leg.customerNumber) : undefined;
  const company = line.company ?? (leg.callId && directNdc.has(leg.callId) ? "Next Day Cleaning" : null) ?? cust?.company ?? null;
  if (!company) return { company: "Direct line (company unknown)", kind: "direct" };
  if (cust && cust.company === company && cust.kind) return { company, kind: cust.kind };
  return { company, kind: line.kind ?? "general" };
}

export const groupLabel = (c: { company: string; kind: string }) =>
  c.kind === "direct" && c.company.startsWith("Direct line") ? c.company : `${c.company} · ${kindLabel(c.kind)}`;

/** Label of the company+line group a leg counts under, e.g. "Fast Maid · New customers". */
export function groupOf(leg: ReportLeg, line: LineInfo | undefined, directNdc: Set<string>, customers: CustomerMap = new Map()): string | null {
  const c = classify(leg, line, directNdc, customers);
  return c ? groupLabel(c) : null;
}

export const easternDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * Count calls and talk time. One phone call = one count per agent (several legs of the same call
 * for the same agent are merged). Incoming = answered by the agent; missed = rang the agent but
 * they did not answer; outgoing = every call they dialed (connected = the other side picked up).
 */
/** Calls shorter than this are spam for the daily report (office rule): not counted for agents. */
export const MIN_REPORT_CALL_SEC = 30;

/** Per-agent totals from merged calls, counting only calls of at least `minSec` seconds. */
export function agentTotalsMin(merged: { leg: ReportLeg; answered: boolean; sec: number }[], minSec: number) {
  const out = new Map<string, Totals>();
  for (const m of merged) {
    if (m.sec < minSec) continue;
    const agent = m.leg.ownerId ?? m.leg.ownerName ?? "?";
    if (!out.has(agent)) out.set(agent, zero());
    const t = out.get(agent)!;
    if (m.leg.direction === "outbound") {
      t.outCalls++;
      if (m.answered) t.outConnected++;
      t.outSec += m.sec;
    } else if (m.answered) {
      t.inCalls++;
      t.inSec += m.sec;
    } else t.missed++;
  }
  return out;
}

/** One company's inbound box: customers counted once a day, plus the plain number of calls. */
export interface CompanyInbound {
  inbound: Set<string>;
  newAns: Set<string>;
  existingAns: Set<string>;
  calls: number;
}

/**
 * Office rule: a customer who calls a company several times in one day counts once, by the first
 * line they reached that day. So someone who called the Existing line, got no answer and ended up
 * on the New line is Existing, not a new call. Calls with no caller number can't be told apart, so
 * each one counts.
 */
export function companyInbound(rows: { id: string; company: string; customerNumber?: string | null; startedAt: Date; kind?: string }[]) {
  const out = new Map<string, CompanyInbound>();
  const seen = new Set<string>();
  for (const r of [...rows].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    if (!out.has(r.company)) out.set(r.company, { inbound: new Set(), newAns: new Set(), existingAns: new Set(), calls: 0 });
    const ci = out.get(r.company)!;
    if (!seen.has(`${r.company}|${r.id}`)) ci.calls++;
    seen.add(`${r.company}|${r.id}`);
    const key = `${easternDay(r.startedAt)}|${r.customerNumber ?? r.id}`;
    ci.inbound.add(key);
    if (ci.newAns.has(key) || ci.existingAns.has(key)) continue;
    if (r.kind === "existing") ci.existingAns.add(key);
    else if (r.kind === "new") ci.newAns.add(key);
  }
  return out;
}

export function aggregate(legs: ReportLeg[], lines: Map<string, LineInfo>, directNdc: Set<string>, customers: CustomerMap = new Map()) {
  type Merged = { leg: ReportLeg; group: string; company: string; kind: string; answered: boolean; sec: number };
  const merged = new Map<string, Merged>();
  for (const leg of legs) {
    const c = classify(leg, lines.get(leg.lineKey), directNdc, customers);
    if (!c) continue;
    const group = groupLabel(c);
    const k = `${leg.ownerId ?? leg.ownerName}|${leg.callId ?? leg.id}|${leg.direction}`;
    const m = merged.get(k);
    if (!m) merged.set(k, { leg, group, company: c.company, kind: c.kind, answered: leg.answered, sec: leg.durationSec });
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
  const byAgentCompanyKind = new Map<string, Totals>(); // agent|company|kind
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
    add(byAgentCompanyKind, `${agent}|${m.company}|${m.kind}`, m);
  }
  // Per company, not per agent: every inbound caller, and the answered New / Existing ones.
  const companyIn = companyInbound(
    [...merged.values()]
      .filter((m) => m.leg.direction === "inbound")
      .map((m) => ({ id: m.leg.callId ?? m.leg.id, company: m.company, customerNumber: m.leg.customerNumber, startedAt: m.leg.startedAt, kind: m.answered ? m.kind : undefined })),
  );
  return { companyIn, byAgentCompanyKind, total, byAgent, byGroup, byAgentGroup, byDayAgent, byDay, byDayAgentGroup, merged: [...merged.values()] };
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
  const exts = new Map<string, string>(); // agent -> extension number
  for (const l of legs) if (l.ownerExt) exts.set(l.ownerId ?? l.ownerName ?? "?", l.ownerExt);
  for (const l of legs) {
    const k = l.ownerId ?? l.ownerName ?? "?";
    if (!names.has(k)) names.set(k, (l.ownerId && crmName.get(l.ownerId)) || l.ownerName || "Unknown");
  }
  // Texts: Zoom Phone SMS (all companies) + texts sent from the CRM (Next Day; agent of the quote/lead).
  const texts = new Map<string, number>(); // agent|company
  const addText = (agent: string, company: string) => texts.set(`${agent}|${company}`, (texts.get(`${agent}|${company}`) ?? 0) + 1);
  const sms = await prisma.smsLog.findMany({ where: { sentAt: { gte: since, lt: until }, ...(ownerId ? { ownerId } : {}) } });
  for (const m of sms) {
    const c = classify({ id: m.id, callId: null, ownerId: m.ownerId, ownerName: m.ownerName, direction: "outbound", answered: true, durationSec: 0, startedAt: m.sentAt, lineKey: m.lineKey, customerNumber: m.customerNumber }, lines.get(m.lineKey), directNdc, customers);
    if (!c) continue;
    const k = m.ownerId ?? m.ownerName ?? "?";
    if (!names.has(k)) names.set(k, (m.ownerId && crmName.get(m.ownerId)) || m.ownerName || "Unknown");
    addText(k, c.company);
  }
  const crmTexts = await prisma.message.findMany({
    // via "zoom" = copies of Zoom texts, already counted from SmsLog above.
    where: { channel: "sms", direction: "out", via: null, status: { in: ["sent", "test"] }, createdAt: { gte: since, lt: until }, leadId: { not: null } },
    select: { quote: { select: { agent: { select: { id: true, name: true, zoomExtId: true } } } }, lead: { select: { agent: { select: { id: true, name: true, zoomExtId: true } } } } },
  });
  for (const t of crmTexts) {
    const a = t.quote?.agent ?? t.lead?.agent;
    if (!a) continue;
    const k = a.zoomExtId ?? `crm:${a.id}`;
    if (ownerId && k !== ownerId) continue;
    if (!names.has(k)) names.set(k, a.name);
    addText(k, "Next Day Cleaning");
  }
  const agg = aggregate(legs, lines, directNdc, customers);
  // Company inbound totals: Zoom's account call log counts every call to a company number, also the ones
  // that hung up in the phone menu before ringing an agent (those have no agent leg).
  if (!ownerId) {
    const acct = await prisma.zoomCall.findMany({
      where: { direction: "inbound", startedAt: { gte: since, lt: until } },
      select: { id: true, callId: true, lineKey: true, customerNumber: true, startedAt: true },
    });
    if (acct.length) {
      const queueKind = new Map<string, string>(); // callId -> new | existing
      for (const l of legs) {
        const k = lines.get(l.lineKey)?.kind;
        // Existing wins: nobody picked up there and the call rolled over to the New line.
        if (l.callId && (k === "existing" || (k === "new" && !queueKind.has(l.callId)))) queueKind.set(l.callId, k);
      }
      // Only the phone-menu choice decides: the New or Existing queue the call went to. Calls that
      // never reached either queue (hung up in the menu, other options) are counted apart.
      agg.companyIn = companyInbound(
        acct.flatMap((a) => {
          const company = lines.get(a.lineKey)?.company;
          return company ? [{ ...a, company, kind: a.callId ? queueKind.get(a.callId) : undefined }] : [];
        }),
      );
    }
  }
  return { legs, lines, directNdc, names, exts, texts, agg };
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
