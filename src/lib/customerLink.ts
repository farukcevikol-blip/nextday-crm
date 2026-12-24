import { prisma } from "@/lib/db";
import { isGoogleRelay } from "@/lib/googleRequest";

/**
 * Make sure a lead that got a quote or a booking has a Customer record (like Launch27,
 * where quoting someone creates the customer). Returns the customer id.
 */
export async function ensureCustomer(
  leadId: string,
  extra: { address?: string | null; city?: string | null; state?: string | null; zip?: string | null } = {},
): Promise<string> {
  const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
  const found =
    (await prisma.customer.findFirst({ where: { leadId } })) ??
    (lead.phone ? await prisma.customer.findFirst({ where: { phone: lead.phone } }) : null) ??
    (lead.email ? await prisma.customer.findFirst({ where: { email: lead.email } }) : null);
  const data = {
    name: lead.name ?? undefined,
    email: lead.email && !isGoogleRelay(lead.email) ? lead.email : undefined, // not Google's relay address
    phone: lead.phone ?? undefined,
    address: extra.address ?? undefined,
    city: extra.city ?? undefined,
    state: extra.state ?? undefined,
    zip: extra.zip ?? undefined,
    leadId,
  };
  if (found) {
    await prisma.customer.update({ where: { id: found.id }, data });
    return found.id;
  }
  return (await prisma.customer.create({ data: { ...data, source: "crm" } })).id;
}
