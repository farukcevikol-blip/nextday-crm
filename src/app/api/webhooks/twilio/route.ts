import { reviveLead } from "@/lib/leadReset";
import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { validTwilioSignature } from "@/lib/twilioSignature";

export const dynamic = "force-dynamic";

const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*$/i;
const START = /^\s*(start|unstop|yes)\s*$/i;
const twiml = () => new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response></Response>", { headers: { "Content-Type": "text/xml" } });

/** Incoming texts (Twilio "A message comes in" webhook): saved on the lead's or customer's conversation. */
export async function POST(req: Request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const params = Object.fromEntries(new URLSearchParams(await req.text())) as Record<string, string>;
  const url = `${(process.env.APP_URL ?? "https://nextday-crm.vercel.app").replace(/\/$/, "")}/api/webhooks/twilio`;
  if (!token || !validTwilioSignature(token, url, params, req.headers.get("x-twilio-signature") ?? "")) {
    return new Response("Forbidden", { status: 403 });
  }
  const from = normalizePhone(params.From);
  const body = (params.Body ?? "").slice(0, 2000);
  const lead = from ? await prisma.lead.findUnique({ where: { phone: from } }) : null;
  // Not a lead: an existing customer we texted from their customer page. Unknown numbers are ignored.
  const customer = !lead && from ? await prisma.customer.findFirst({ where: { phone: from, leadId: null }, orderBy: { updatedAt: "desc" } }) : null;
  if (!lead && !customer) return twiml();
  await prisma.message.create({
    data: { leadId: lead?.id ?? null, customerId: customer?.id ?? null, channel: "sms", direction: "in", to: params.To ?? "", body, status: "received", providerId: params.MessageSid },
  });
  const stop = STOP.test(body), start = START.test(body);
  if (lead && !stop) await reviveLead(lead.id);
  if (lead && (stop || (start && lead.smsOptOut))) await prisma.lead.update({ where: { id: lead.id }, data: { smsOptOut: stop } });
  if (customer && (stop || (start && customer.smsOptOut))) await prisma.customer.update({ where: { id: customer.id }, data: { smsOptOut: stop } });
  return twiml();
}
