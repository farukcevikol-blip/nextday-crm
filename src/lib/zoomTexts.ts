import { reviveLead } from "./leadReset";
/**
 * Texts agents send and receive in Zoom Phone, copied into the CRM conversation of the matching
 * Next Day lead (or existing customer), so the CRM "Texts" page shows the whole conversation.
 * Sources: the Zoom webhook (phone.sms_sent / phone.sms_received, live) and the Zoom SMS history
 * sync (fills anything the webhook missed). Each Zoom message is saved once (providerId + via "zoom").
 */
import { prisma } from "./db";
import { normalizePhone } from "./phone";

type Rec = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const external = (v: unknown) => {
  const s = str(v);
  return s && s.replace(/\D/g, "").length >= 10 ? normalizePhone(s) : null;
};

export const ZOOM_TEXT_EVENTS = new Set(["phone.sms_sent", "phone.sms_received"]);

export interface ZoomText {
  id: string; // Zoom message_id
  direction: "out" | "in";
  ourNumber: string | null; // the company / agent number in Zoom
  customerNumber: string;
  body: string;
  at: Date;
  senderName: string | null; // agent name on outgoing texts
}

const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*$/i;
const START = /^\s*(start|unstop|yes)\s*$/i;

/**
 * One Zoom message, from a webhook payload object or an SMS history item.
 * `direction` comes from the event name (webhook) or the item's own direction (history).
 */
export function parseZoomText(o: Rec, direction: "out" | "in"): ZoomText | null {
  const sender = (o.sender ?? {}) as Rec;
  const to = (Array.isArray(o.to_members) ? (o.to_members as Rec[]) : [])[0] ?? {};
  const id = str(o.message_id);
  const at = str(o.date_time);
  if (!id || !at || str(o.failure_reason)) return null;
  const from = external(sender.phone_number);
  const toNum = external(to.phone_number);
  const customerNumber = direction === "out" ? toNum : from;
  if (!customerNumber) return null;
  const body = String(o.message ?? "").slice(0, 2000);
  const attachments = Array.isArray(o.attachments) ? o.attachments.length : 0;
  return {
    id,
    direction,
    ourNumber: direction === "out" ? from : toNum,
    customerNumber,
    body: body || (attachments ? "[Picture / file sent in Zoom]" : ""),
    at: new Date(at),
    senderName: direction === "out" ? str(sender.display_name) : null,
  };
}

/** Webhook body → text, or null for other events. */
export function parseZoomTextEvent(body: Rec): ZoomText | null {
  const ev = String(body.event ?? "");
  if (!ZOOM_TEXT_EVENTS.has(ev)) return null;
  const o = ((body.payload as Rec | undefined)?.object ?? {}) as Rec;
  return parseZoomText(o, ev === "phone.sms_sent" ? "out" : "in");
}

/**
 * A Zoom number that belongs to another company (Fast Maid, Noble, Shiny) is left out, so their
 * texts never land on a Next Day lead. Agent direct lines and unmapped numbers are kept.
 */
export async function isOtherCompanyNumber(ourNumber: string | null) {
  if (!ourNumber) return false;
  const line = await prisma.phoneLine.findUnique({ where: { key: `n:${ourNumber}` }, select: { company: true, kind: true } });
  return Boolean(line?.company && line.company !== "Next Day Cleaning" && line.kind !== "direct");
}

/** Save one Zoom text on the matching lead or customer conversation. Returns true when newly saved. Never throws. */
export async function saveZoomText(t: ZoomText): Promise<boolean> {
  try {
    if (await prisma.message.findFirst({ where: { providerId: t.id, via: "zoom" }, select: { id: true } })) return false;
    if (await isOtherCompanyNumber(t.ourNumber)) return false;
    const lead = await prisma.lead.findUnique({ where: { phone: t.customerNumber }, select: { id: true, smsOptOut: true } });
    const customer = lead
      ? null
      : await prisma.customer.findFirst({ where: { phone: t.customerNumber, leadId: null }, orderBy: { updatedAt: "desc" }, select: { id: true, smsOptOut: true } });
    if (!lead && !customer) return false;
    await prisma.message.create({
      data: {
        leadId: lead?.id ?? null,
        customerId: customer?.id ?? null,
        channel: "sms",
        direction: t.direction,
        to: t.direction === "out" ? t.customerNumber : (t.ourNumber ?? ""),
        body: t.body,
        status: t.direction === "out" ? "sent" : "received",
        providerId: t.id,
        via: "zoom",
        senderName: t.senderName,
        createdAt: t.at,
      },
    });
    // A customer who answers STOP in Zoom is opted out of CRM texts too.
    if (t.direction === "in") {
      const who = lead ?? customer!;
      const stop = STOP.test(t.body);
      if (lead && !stop) await reviveLead(lead.id, t.at);
      if (stop || (START.test(t.body) && who.smsOptOut)) {
        if (lead) await prisma.lead.update({ where: { id: lead.id }, data: { smsOptOut: stop } });
        else await prisma.customer.update({ where: { id: customer!.id }, data: { smsOptOut: stop } });
      }
    }
    return true;
  } catch (e) {
    // Two deliveries of the same message at once: the unique index keeps one.
    if ((e as { code?: string }).code !== "P2002") console.error("zoom texts: could not save", e);
    return false;
  }
}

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
