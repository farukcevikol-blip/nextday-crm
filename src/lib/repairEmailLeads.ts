import { prisma } from "./db";
import { isOurReply, parseLeadEmail, splitAddress, type InboundEmail } from "./emailLead";
import { linkRecentBooking } from "./emailIngest";
import { linkEarlierCalls } from "./earlierCalls";
import { mergeBareLead } from "./mergeLeads";

/** A stored lead email ("Lead email (Yelp) from X <a@b>" + address line + text) back to its parts (pure). */
export function storedEmail(subject: string | null, body: string): InboundEmail | null {
  const m = body.match(/^Lead email \([^)\n]*\) from ([^\n]*)\n(?:Address: [^\n]*\n)?\n?([\s\S]*)$/);
  if (!m) return null;
  const from = splitAddress(m[1]);
  return { from: from.email, fromName: from.name, replyTo: null, subject: subject ?? "", text: m[2], messageId: null };
}

/**
 * Lead emails of the last `days` days that were read wrongly: our own replies become outgoing
 * emails, and a lead without a phone is read again: merged into the same person's other lead,
 * or its name / phone / email filled in.
 */
export async function repairEmailLeads(days = 30) {
  const out = { emails: 0, replies: 0, merged: 0, fixed: 0 };
  const messages = await prisma.message.findMany({
    where: { channel: "email", direction: "in", leadId: { not: null }, body: { startsWith: "Lead email (" }, createdAt: { gte: new Date(Date.now() - days * 864e5) } },
    orderBy: { createdAt: "asc" },
  });
  for (const m of messages) {
    const email = storedEmail(m.subject, m.body);
    if (!email) continue;
    out.emails++;
    const p = parseLeadEmail(email);
    if (isOurReply(email)) {
      await prisma.message.update({ where: { id: m.id }, data: { direction: "out", status: "sent", to: p.email ?? "customer", body: email.text } });
      out.replies++;
    }
    // Read the lead now: an earlier email of this loop may have merged or fixed it.
    const leadId = (await prisma.message.findUnique({ where: { id: m.id }, select: { leadId: true } }))?.leadId;
    const lead = leadId ? await prisma.lead.findUnique({ where: { id: leadId } }) : null;
    if (!lead || lead.phone) continue;
    const other =
      (p.phone && (await prisma.lead.findFirst({ where: { phone: p.phone, id: { not: lead.id } } }))) ||
      (p.email && (await prisma.lead.findFirst({ where: { email: p.email, id: { not: lead.id } } }))) ||
      null;
    if (other) {
      if (await mergeBareLead(lead.id, other.id)) out.merged++;
      continue;
    }
    // "jane@x.comphone" was read from "jane@x.comPhone:".
    const badEmail = !!p.email && !!lead.email && lead.email !== p.email && lead.email.startsWith(p.email);
    const data = {
      ...(p.phone ? { phone: p.phone } : {}),
      ...(p.email && (badEmail || !lead.email) ? { email: p.email } : {}),
      ...(p.name && !lead.name ? { name: p.name } : {}),
    };
    if (Object.keys(data).length === 0) continue;
    // Checked against Launch27 again with the right phone / email (15-minute check).
    await prisma.lead.update({ where: { id: lead.id }, data: { ...data, existingCheckedAt: null } });
    out.fixed++;
    await linkRecentBooking(lead.id);
    await linkEarlierCalls(lead.id);
  }
  return out;
}
