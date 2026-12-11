import { prisma } from "@/lib/db";
import { BookingForm, type BookingDefaults } from "@/components/BookingForm";
import { dateToDay, todayEastern } from "@/lib/calendar";
import { frequencyFor, typeForService } from "@/lib/bookingOptions";
import { formatPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

export default async function NewBooking({ searchParams }: { searchParams: Promise<{ quote?: string; lead?: string; customer?: string; error?: string }> }) {
  const sp = await searchParams;
  const [quote, teams, agents] = await Promise.all([
    sp.quote ? prisma.quote.findUnique({ where: { id: sp.quote }, include: { lead: true } }) : null,
    prisma.team.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    prisma.agent.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const customer = sp.customer ? await prisma.customer.findUnique({ where: { id: sp.customer } }) : null;
  const leadId = sp.lead ?? customer?.leadId;
  const lead = quote?.lead ?? (leadId ? await prisma.lead.findUnique({ where: { id: leadId } }) : null);
  const who = lead ?? customer;
  const [firstName, ...rest] = (who?.name ?? "").split(/\s+/);
  const d: BookingDefaults = {
    quoteId: quote?.id,
    leadId: lead?.id,
    customerId: customer?.id,
    email: who?.email ?? undefined,
    firstName: firstName || undefined,
    lastName: rest.join(" ") || undefined,
    phone: who?.phone ? formatPhone(who.phone) : undefined,
    address: customer?.address ?? undefined,
    city: customer?.city ?? undefined,
    state: customer?.state ?? undefined,
    zip: customer?.zip ?? undefined,
    frequency: frequencyFor(quote?.frequency),
    serviceType: typeForService(quote?.service ?? lead?.serviceType),
    servicePrice: quote ? Number(quote.price) : lead?.quotedPrice ? Number(lead.quotedPrice) : undefined,
    date: quote?.serviceDate ? dateToDay(quote.serviceDate) : todayEastern(),
    agentId: quote?.agentId ?? lead?.agentId ?? undefined,
    notes: quote?.notes ?? undefined,
  };
  return (
    <>
      <h1>New Booking{quote ? <span style={{ fontSize: 15, fontWeight: 500, color: "var(--muted)" }}> · from quote ${Number(quote.price)}</span> : null}</h1>
      <BookingForm d={d} teams={teams} agents={agents} error={sp.error} />
    </>
  );
}
