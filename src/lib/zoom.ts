import { createHmac, timingSafeEqual } from "node:crypto";
import { normalizePhone } from "./phone";

/**
 * Zoom webhook signature: header x-zm-signature = "v0=" + HMAC_SHA256(secret, `v0:${timestamp}:${rawBody}`)
 * with timestamp from header x-zm-request-timestamp.
 */
export function verifyZoomSignature(opts: {
  secret: string;
  rawBody: string;
  timestamp: string | null;
  signature: string | null;
  nowMs?: number;
}): boolean {
  const { secret, rawBody, timestamp, signature } = opts;
  if (!timestamp || !signature) return false;
  const ageSec = Math.abs((opts.nowMs ?? Date.now()) / 1000 - Number(timestamp));
  if (!Number.isFinite(ageSec) || ageSec > 300) return false; // replay guard: 5 minutes
  const expected = "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Response for Zoom's endpoint.url_validation challenge. */
export function zoomUrlValidation(secret: string, plainToken: string) {
  return {
    plainToken,
    encryptedToken: createHmac("sha256", secret).update(plainToken).digest("hex"),
  };
}

export const ZOOM_CALL_EVENTS = new Set([
  "phone.caller_call_history_completed",
  "phone.callee_call_history_completed",
  // legacy names, still sent to older apps
  "phone.caller_call_log_completed",
  "phone.callee_call_log_completed",
]);

/**
 * Which Zoom calls belong in the CRM: only Next Day Cleaning new-customer calls.
 * The Zoom account also carries 3 other companies and the existing-customer lines.
 * Inbound: routed through the "NextDay New" call queue (ext 808).
 * Outbound: dialed from Next Day's number (ingest keeps only calls to known leads).
 * Override with env NDC_QUEUE_EXTS / NDC_QUEUE_NAMES / NDC_NUMBERS (comma separated).
 */
const list = (v: string | undefined, d: string) => (v ?? d).split(",").map((x) => x.trim()).filter(Boolean);
export const NDC = {
  queueExts: list(process.env.NDC_QUEUE_EXTS, "808"),
  queueNames: list(process.env.NDC_QUEUE_NAMES, "NextDay New").map((x) => x.toLowerCase()),
  numbers: list(process.env.NDC_NUMBERS, "+12026157744"),
};

/** ndc_direct: an agent's own-line call that the transcript showed is for Next Day (see directCalls.ts). */
export type CallScope = "ndc_new" | "ndc_outbound" | "ndc_direct" | "other";

const s2 = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

export function callScope(r: Record<string, unknown>, direction: "inbound" | "outbound"): CallScope {
  if (direction === "outbound") {
    const from = normalizePhone(s2(r.caller_did_number) ?? s2(r.caller_number));
    return from && NDC.numbers.includes(from) ? "ndc_outbound" : "other";
  }
  const exts = [r.handler_ext_number, r.operator_ext_number].map(s2);
  const names = [r.handler_name, r.operator_name].map((x) => s2(x)?.toLowerCase() ?? null);
  if (exts.some((e) => e && NDC.queueExts.includes(e))) return "ndc_new";
  if (names.some((n) => n && NDC.queueNames.includes(n))) return "ndc_new";
  return "other";
}

export interface ParsedCall {
  scope: CallScope;
  zoomCallId: string;
  /** Zoom call_id, shared by every leg (and the recording) of one phone call. */
  callId: string | null;
  direction: "inbound" | "outbound";
  agentExtId: string | null;
  agentName: string | null;
  fromNumber: string | null;
  toNumber: string | null;
  customerNumber: string | null;
  startedAt: Date;
  durationSec: number;
  result: string | null;
  answered: boolean;
}

/** A leg counts as handled by the agent only if they actually talked to the customer. */
export function isAnswered(durationSec: number, result: string | null): boolean {
  if (result && /miss|no[ _]?answer|unanswer|voicemail|reject|busy|abandon|cancel|fail/i.test(result)) return false;
  if (result && /answer|connect|accept|succeed/i.test(result)) return true;
  return durationSec > 0;
}

/** Seconds talked: Zoom's duration if sent, else end_time minus answer_time (or start_time if answered). */
export function callDuration(r: Record<string, unknown>, answeredByResult: boolean): number {
  const d = Number(r.duration);
  if (Number.isFinite(d) && d > 0) return Math.round(d);
  const end = Date.parse(String(r.end_time ?? r.call_end_time ?? ""));
  const from = Date.parse(String(r.answer_time ?? r.answer_start_time ?? (answeredByResult ? r.start_time : "") ?? ""));
  if (Number.isFinite(end) && Number.isFinite(from) && end > from) return Math.round((end - from) / 1000);
  return 0;
}

type Rec = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);

/**
 * Parse call records out of a Zoom call history / call log webhook.
 * Field names follow Zoom's call history docs; the payload shape is read tolerantly
 * (object.call_logs[], object.call_history[], or a single record on object).
 * TODO: confirm against a real "Send test event" payload from the Zoom app.
 */
export function parseZoomCallEvent(body: Rec): ParsedCall[] {
  const object = ((body.payload as Rec | undefined)?.object ?? {}) as Rec;
  const list =
    (Array.isArray(object.call_logs) && (object.call_logs as Rec[])) ||
    (Array.isArray(object.call_history) && (object.call_history as Rec[])) ||
    [object];
  // The Zoom user who owns this call log (one event is sent per participating user).
  const ownerId = str(object.user_id) ?? str(object.extension_id);
  const out: ParsedCall[] = [];
  for (const r of list) {
    // Prefer the per-user log id so a missed ring and the answered leg are stored separately.
    const id = str(r.id) ?? str(r.call_id);
    const start = str(r.start_time) ?? str(r.date_time);
    if (!id || !start) continue;
    const direction = r.direction === "outbound" ? "outbound" : "inbound";
    const fromNumber = normalizePhone(str(r.caller_did_number) ?? str(r.caller_number));
    const toNumber = normalizePhone(str(r.callee_did_number) ?? str(r.callee_number));
    const agentExtId =
      ownerId ?? (direction === "inbound" ? str(r.callee_ext_id) : str(r.caller_ext_id));
    // The log owner's name: callee events belong to the callee, caller events to the caller.
    const ev = String(body.event ?? "");
    const ownerIsCallee = ev.includes("callee") || (!ev.includes("caller") && direction === "inbound");
    const agentName = str(object.user_name) ?? (ownerIsCallee ? str(r.callee_name) : str(r.caller_name));
    const result = str(r.call_result) ?? str(r.result);
    const answered = isAnswered(callDuration(r, false), result);
    const durationSec = answered ? callDuration(r, true) : 0;
    out.push({
      scope: callScope(r, direction),
      zoomCallId: id,
      callId: str(r.call_id),
      direction,
      agentExtId,
      agentName,
      fromNumber,
      toNumber,
      customerNumber: direction === "inbound" ? fromNumber : toNumber,
      startedAt: new Date(start),
      durationSec,
      result,
      answered,
    });
  }
  return out;
}

export const ZOOM_RECORDING_EVENTS = new Set(["phone.recording_completed"]);

export interface ParsedRecording {
  zoomRecordingId: string;
  zoomCallId: string | null;
  direction: "inbound" | "outbound";
  ownerId: string | null;
  ownerName: string | null;
  /** "user" or "callQueue": a queue-owned recording gets its agent from the answered leg. */
  ownerType: string | null;
  customerNumber: string | null;
  startedAt: Date;
  durationSec: number;
  downloadUrl: string;
}

/** Parse phone.recording_completed (payload.object.recordings[]). */
export function parseZoomRecordingEvent(body: Rec): ParsedRecording[] {
  const object = ((body.payload as Rec | undefined)?.object ?? {}) as Rec;
  const list = Array.isArray(object.recordings) ? (object.recordings as Rec[]) : [object];
  const out: ParsedRecording[] = [];
  for (const r of list) {
    const id = str(r.id);
    const url = str(r.download_url);
    const start = str(r.date_time) ?? str(r.start_time);
    if (!id || !url || !start) continue;
    const direction = r.direction === "outbound" ? "outbound" : "inbound";
    const owner = (r.owner ?? {}) as Rec;
    const caller = normalizePhone(str(r.caller_number));
    const callee = normalizePhone(str(r.callee_number));
    out.push({
      zoomRecordingId: id,
      zoomCallId: str(r.call_id),
      direction,
      ownerId: str(owner.id),
      ownerType: str(owner.type),
      ownerName: str(owner.name) ?? (direction === "inbound" ? str(r.callee_name) : str(r.caller_name)),
      customerNumber: direction === "inbound" ? caller : callee,
      startedAt: new Date(start),
      durationSec: Number(r.duration ?? 0) || 0,
      downloadUrl: url,
    });
  }
  return out;
}

/** Real-time call events: the lead is made while the phone is still ringing. */
export const ZOOM_RING_EVENTS = new Set(["phone.callee_ringing", "phone.callee_answered"]);

export interface ParsedRing {
  event: "ringing" | "answered";
  callId: string | null;
  callerNumber: string | null;
  /** True when the call came through the NextDay New queue (ext 808). */
  ndcNew: boolean;
  agentExtId: string | null;
  agentName: string | null;
}

/**
 * Reads phone.callee_ringing / phone.callee_answered. A queue call reaches the agent
 * "forwarded by" the call queue, so the queue's extension or name is looked for in
 * forwarded_by, redirect_forwarded_by and callee.
 */
export function parseZoomRingEvent(body: Rec): ParsedRing | null {
  const ev = String(body.event ?? "");
  if (!ZOOM_RING_EVENTS.has(ev)) return null;
  const o = ((body.payload as Rec | undefined)?.object ?? {}) as Rec;
  const caller = (o.caller ?? {}) as Rec;
  const callee = (o.callee ?? {}) as Rec;
  const hops = [o.forwarded_by, o.redirect_forwarded_by, callee].filter((x): x is Rec => !!x && typeof x === "object");
  const ndcNew = hops.some((h) => {
    const ext = s2(h.extension_number);
    const name = s2(h.name ?? h.display_name)?.toLowerCase() ?? null;
    return (!!ext && NDC.queueExts.includes(ext)) || (!!name && NDC.queueNames.includes(name));
  });
  return {
    event: ev.endsWith("answered") ? "answered" : "ringing",
    callId: s2(o.call_id),
    callerNumber: normalizePhone(s2(caller.phone_number) ?? s2(caller.extension_number)),
    ndcNew,
    agentExtId: s2(callee.user_id) ?? s2(callee.extension_id),
    agentName: s2(callee.name) ?? s2(callee.display_name),
  };
}
