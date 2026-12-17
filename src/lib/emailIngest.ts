import { prisma } from "./db";
import { scrubText } from "./scrub";
import { parseLeadEmail, type InboundEmail } from "./emailLead";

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
      createdAt: { gte: new Date(Date.now() - 14 * 864e5) },
      customer: { OR: [lead.phone ? { phone: lead.phone } : {}, lead.email ? { email: lead.email } : {}].filter((x) => Object.keys(x).length) },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!booking) return false;
  await prisma.booking.update({ where: { id: booking.id }, data: { leadId: lead.id, agentId: booking.agentId ?? lead.agentId } });
  if (booking.customerId) await prisma.customer.updateMany({ where: { id: booking.customerId, leadId: null }, data: { leadId: lead.id } });
  await prisma.lead.update({ where: { id: lead.id }, data: { status: "BOOKED", bookedAt: lead.bookedAt ?? booking.createdAt } });
  return true;
}

/**
 * A lead email from info@: find or create the lead (by phone, then email) and keep the whole email
 * on the lead's Emails page. Emails with no phone and no customer email are not leads (newsletters,
 * receipts...) and are only logged.
 */
export async function ingestLeadEmail(email: InboundEmail): Promise<EmailIngestResult> {
  if (email.messageId) {
    const seen = await prisma.message.findFirst({ where: { channel: "email", direction: "in", providerId: email.messageId } });
    if (seen) {
      const booked = seen.leadId ? await linkRecentBooking(seen.leadId) : false;
      return { ok: true, status: "duplicate", reason: "already received", booked };
    }
  }
  const p = parseLeadEmail(email);
  if (!p.phone && !p.email) return { ok: true, status: "skipped", reason: "no phone or customer email found" };

  const existing =
    (p.phone && (await prisma.lead.findUnique({ where: { phone: p.phone } }))) ||
    (p.email && (await prisma.lead.findUnique({ where: { email: p.email } }))) ||
    null;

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
      },
    });
    leadId = existing.id;
  } else {
    const lead = await prisma.lead.create({
      data: { name: p.name, phone: p.phone, email: p.email, source: p.source, serviceType: p.service },
    });
    leadId = lead.id;
  }

  // Same email already on this lead (e.g. sent again without a usable id): keep one copy.
  const subject = email.subject.slice(0, 300) || null;
  const same = await prisma.message.findMany({
    where: { leadId, channel: "email", direction: "in", subject },
    select: { id: true, body: true },
    orderBy: { createdAt: "asc" },
  });
  const textKey = scrubText(email.text).slice(0, 2000);
  const copies = same.filter((m) => m.body.includes(textKey.slice(0, 500)));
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
      body: scrubText(`${header}\n\n${email.text}`).slice(0, 20000),
      status: "received",
      providerId: email.messageId,
    },
  });
  const booked = await linkRecentBooking(leadId);
  return { ok: true, status: existing ? "updated" : "created", leadId, booked };
}
