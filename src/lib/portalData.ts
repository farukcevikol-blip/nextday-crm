import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { addDays, dateToDay, todayEastern } from "@/lib/calendar";
import { forecastDates, frequencyWeeks } from "@/lib/recurring";

/** Everything the customer portal (/q/<token>) shows, found from the secret quote link. */
export async function portalFor(token: string) {
  const quote = await prisma.quote.findUnique({ where: { token }, include: { lead: true } });
  if (!quote) notFound();
  const lead = quote.lead;
  const customer = await prisma.customer.findFirst({
    where: { OR: [{ leadId: lead.id }, ...(lead.phone ? [{ phone: lead.phone }] : []), ...(lead.email ? [{ email: lead.email }] : [])] },
    orderBy: { createdAt: "asc" },
  });
  const mine = { OR: [{ leadId: lead.id }, ...(customer ? [{ customerId: customer.id }] : [])] };
  return { quote, lead, customer, mine };
}

export type Visit = { key: string; day: string; startMin: number | null; durationMin: number | null; service: string | null; frequency: string | null; amount: number | null; address: string | null; status: "upcoming" | "done" | "cancelled" };

/** Upcoming visits (with the next recurring ones), past visits and cancelled ones. */
export async function portalVisits(mine: { OR: object[] }) {
  const bookings = await prisma.booking.findMany({ where: { AND: [mine, { serviceDate: { not: null } }] }, orderBy: { serviceDate: "asc" } });
  const today = todayEastern();
  const toVisit = (b: (typeof bookings)[number], day: string, status: Visit["status"]): Visit => ({
    key: `${b.id}:${day}`,
    day,
    startMin: b.startMin,
    durationMin: b.durationMin,
    service: b.package ?? b.serviceType,
    frequency: b.frequency,
    amount: b.amount != null ? Number(b.amount) : null,
    address: [b.address, b.city, [b.state, b.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
    status,
  });
  const out: Visit[] = [];
  const live = bookings.filter((b) => b.status !== "CANCELLED");
  for (const b of bookings) {
    const day = dateToDay(b.serviceDate!);
    if (b.status === "CANCELLED") { out.push(toVisit(b, day, "cancelled")); continue; }
    out.push(toVisit(b, day, b.status === "COMPLETED" || day < today ? "done" : "upcoming"));
    const weeks = frequencyWeeks(b.frequency);
    if (!weeks) continue;
    const next = live.map((o) => (o.id !== b.id ? dateToDay(o.serviceDate!) : "")).filter((d) => d > day).sort()[0];
    for (const d of forecastDates(day, weeks, addDays(today, 1), addDays(today, 8 * 7), next)) {
      if (d > day) out.push(toVisit(b, d, "upcoming"));
    }
  }
  const seen = new Set<string>();
  const uniq = out.filter((v) => (seen.has(`${v.day}|${v.status}`) ? false : (seen.add(`${v.day}|${v.status}`), true)));
  return {
    upcoming: uniq.filter((v) => v.status === "upcoming").sort((a, b) => a.day.localeCompare(b.day)),
    done: uniq.filter((v) => v.status === "done").sort((a, b) => b.day.localeCompare(a.day)),
    cancelled: uniq.filter((v) => v.status === "cancelled").sort((a, b) => b.day.localeCompare(a.day)),
  };
}
