import { prisma } from "./db";
import { scrubText } from "./scrub";
import { parseLeadEmail, type InboundEmail } from "./emailLead";

export type EmailIngestResult =
  | { ok: true; status: "created" | "updated"; leadId: string }
  | { ok: true; status: "duplicate" | "skipped"; reason: string };

/**
 * A lead email from info@: find or create the lead (by phone, then email) and keep the whole email
 * on the lead's Emails page. Emails with no phone and no customer email are not leads (newsletters,
 * receipts...) and are only logged.
 */
export async function ingestLeadEmail(email: InboundEmail): Promise<EmailIngestResult> {
  if (email.messageId) {
    const seen = await prisma.message.findFirst({ where: { channel: "email", direction: "in", providerId: email.messageId } });
    if (seen) return { ok: true, status: "duplicate", reason: "already received" };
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
      subject: email.subject.slice(0, 300) || null,
      body: scrubText(`${header}\n\n${email.text}`).slice(0, 20000),
      status: "received",
      providerId: email.messageId,
    },
  });
  return { ok: true, status: existing ? "updated" : "created", leadId };
}
