import { reviveLead } from "./leadReset";
import { checkLeadSoon } from "./existingLeads";
import { EXISTING_GAP_MS } from "./leadStatus";
import { prisma } from "./db";
import { scrubText } from "./scrub";
import { isGoogleRelay, parseGoogleRequest } from "./googleRequest";
import { isOurReply, parseLeadEmail, type InboundEmail } from "./emailLead";
import { findLeadByContact } from "./mergeLeads";
import { linkEarlierCalls } from "./earlierCalls";

export type EmailIngestResult =
  | { ok: true; status: "created" | "updated"; leadId: string; booked?: boolean }
  | { ok: true; status: "duplicate"; reason: string; booked?: boolean }
  | { ok: true; status: "skipped"; reason: string };

/**
 * The customer may already have been booked in Launch27 before their lead email reached the CRM
 * (the booking webhook then saw no lead and filed it as an existing-customer booking). Link such
 * a recent Launch27 booking to the lead and mark the lead Booked.
 */
export async function linkRecentBooking(leadId: string): Promise<boolean> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.status === "BOOKED" || lead.status === "RECURRING") return false;
  if (!lead.phone && !lead.email) return false;
  const booking = await prisma.booking.findFirst({
    where: {
      leadId: null,
      launch27Id: { not: null },
      status: { in: ["ACTIVE", "COMPLETED"] },
      // An earlier booking means they were a customer already, not a lead who booked.
      createdAt: { gte: new Date(Math.max(Date.now() - 14 * 864e5, lead.createdAt.getTime() - EXISTING_GAP_MS)) },
      customer: { OR: [lead.phone ? { phone: lead.phone } : {}, lead.email ? { email: lead.email } : {}].filter((x) => Object.keys(x).length) },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!booking) return false;
  await reviveLead(lead.id, booking.createdAt);
  await prisma.booking.update({ where: { id: booking.id }, data: { leadId: lead.id, agentId: booking.agentId ?? lead.agentId } });
  if (booking.customerId) await prisma.customer.updateMany({ where: { id: booking.customerId, leadId: null }, data: { leadId: lead.id } });
  await prisma.lead.update({ where: { id: lead.id }, data: { status: "BOOKED", bookedAt: lead.bookedAt ?? booking.createdAt } });
  return true;
}

/**
 * An email that was stored late (e.g. resent after the Zapier stop) gets its real arrival time,
 * and so does the lead it created, so it counts on the day the customer wrote.
 */
async function backdate(seen: { id: string; leadId: string | null; createdAt: Date }, at: Date | null) {
  if (!at || seen.createdAt.getTime() - at.getTime() < 10 * 60e3) return;
  await prisma.message.update({ where: { id: seen.id }, data: { createdAt: at } });
  if (!seen.leadId) return;
  const lead = await prisma.lead.findUnique({ where: { id: seen.leadId }, select: { createdAt: true } });
  // Only a lead this email created (made within a minute of storing it) moves back in time.
  if (lead && lead.createdAt > at && Math.abs(lead.createdAt.getTime() - seen.createdAt.getTime()) < 60e3) {
    await prisma.lead.update({ where: { id: seen.leadId }, data: { createdAt: at } });
  }
}

/**
 * A lead email from info@: find or create the lead (by phone, then email) and keep the whole email
 * on the lead's Emails page. Emails with no phone and no customer email are not leads (newsletters,
 * receipts...) and are only logged.
 */
export async function ingestLeadEmail(email: InboundEmail): Promise<EmailIngestResult> {
  if (email.messageId) {
    const seen = await prisma.message.findFirst({ where: { channel: "email", providerId: email.messageId } });
    if (seen) {
      await backdate(seen, email.receivedAt ?? null);
      const booked = seen.leadId ? await linkRecentBooking(seen.leadId) : false;
      return { ok: true, status: "duplicate", reason: "already received", booked };
    }
  }
  const p = parseLeadEmail(email);
  const ours = isOurReply(email);
  if (!p.phone && !p.email && !(ours && email.to)) return { ok: true, status: "skipped", reason: "no phone or customer email found" };

  // The same person may have called too: match by phone, then email.
  const existing = (await findLeadByContact(p.phone, p.email)) ?? (ours && email.to ? await prisma.lead.findUnique({ where: { email: email.to } }) : null);

  // Our own answer to a lead: keep it on that lead as a sent email, never as a new lead.
  if (ours) {
    if (!existing) return { ok: true, status: "skipped", reason: "our own reply, no lead found" };
    await prisma.message.create({
      data: {
        leadId: existing.id,
        channel: "email",
        direction: "out",
        to: p.email ?? existing.email ?? "customer",
        subject: email.subject.slice(0, 300) || null,
        body: scrubText(email.text).slice(0, 20000),
        status: "sent",
        providerId: email.messageId,
        ...(email.receivedAt ? { createdAt: email.receivedAt } : {}),
      },
    });
    return { ok: true, status: "updated", leadId: existing.id };
  }

  if (p.notNew && !existing) return { ok: true, status: "skipped", reason: "message of a conversation without a lead" };
  // Google emails: keep only what the customer wrote, not the email's design text.
  const text = isGoogleRelay(email.from) ? (parseGoogleRequest(email.subject, email.text)?.message ?? email.text) : email.text;

  let leadId: string;
  if (existing) {
    // Fill gaps only; the email address may belong to another lead (unique), so check first.
    const emailFree = p.email && !existing.email && !(await prisma.lead.findUnique({ where: { email: p.email } }));
    const phoneFree = p.phone && !existing.phone && !(await prisma.lead.findUnique({ where: { phone: p.phone } }));
    await prisma.lead.update({
      where: { id: existing.id },
      data: {
        name: existing.name ?? p.name ?? undefined,
        email: emailFree ? p.email : undefined,
        phone: phoneFree ? p.phone : undefined,
        serviceType: existing.serviceType ?? p.service ?? undefined,
        // A lead first opened without a known source (a call, a plain form email) takes the one this message names.
        source: existing.source === "OTHER" && p.source !== "OTHER" ? p.source : undefined,
        ...(phoneFree || emailFree ? { existingCheckedAt: null } : {}),
      },
    });
    leadId = existing.id;
    if (phoneFree || emailFree) checkLeadSoon(existing.id); // look up the new phone / email in Launch27
  } else {
    const lead = await prisma.lead.create({
      data: { name: p.name, phone: p.phone, email: p.email, source: p.source, serviceType: p.service, ...(email.receivedAt ? { createdAt: email.receivedAt } : {}) },
    });
    leadId = lead.id;
    checkLeadSoon(lead.id);
  }

  // Same email already on this lead (e.g. sent again without a usable id): keep one copy.
  const subject = email.subject.slice(0, 300) || null;
  const same = await prisma.message.findMany({
    where: { leadId, channel: "email", direction: "in", subject },
    select: { id: true, body: true },
    orderBy: { createdAt: "asc" },
  });
  const textKey = scrubText(text).slice(0, 2000);
  // Short chat messages ("Yes") repeat: for Google only the message id tells copies apart.
  const copies = isGoogleRelay(email.from) ? [] : same.filter((m) => m.body.includes(textKey.slice(0, 500)));
  if (copies.length > 0) {
    if (copies.length > 1) await prisma.message.deleteMany({ where: { id: { in: copies.slice(1).map((m) => m.id) } } });
    const booked = await linkRecentBooking(leadId);
    return { ok: true, status: "duplicate", reason: "same email already on lead", booked };
  }

  const header = [
    `Lead email (${p.sourceLabel}) from ${email.fromName ? `${email.fromName} <${email.from}>` : email.from ?? "unknown"}`,
    p.address && `Address: ${p.address}`,
  ].filter(Boolean).join("\n");
  await prisma.message.create({
    data: {
      leadId,
      channel: "email",
      direction: "in",
      to: "info@nextdaycleaning.com",
      subject,
      body: scrubText(`${header}\n\n${text}`).slice(0, 20000),
      status: "received",
      providerId: email.messageId,
      ...(email.receivedAt ? { createdAt: email.receivedAt } : {}),
    },
  });
  // Wrote to us again: a lead hidden by "start Leads fresh" comes back.
  if (existing) await reviveLead(leadId, email.receivedAt ?? new Date());
  const booked = await linkRecentBooking(leadId);
  try {
    await linkEarlierCalls(leadId); // agents may have called this customer before the email reached us
  } catch {
    // never lose the email because of this
  }
  return { ok: true, status: existing ? "updated" : "created", leadId, booked };
}
