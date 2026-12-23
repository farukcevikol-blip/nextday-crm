import { prisma } from "./db";

/** Digits of a phone number typed any way ("(703) 555-01", "7035550"), or null if it is not a phone number. */
export function phoneDigits(q: string): string | null {
  if (/[a-z@]/i.test(q)) return null;
  const d = q.replace(/\D/g, "");
  if (d.length < 4) return null;
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
}

/** Leads, customers and bookings matching a name, phone, email or Launch27 booking number. */
export async function searchAll(raw: string) {
  const q = raw.trim();
  if (q.length < 2) return { leads: [], customers: [], bookings: [] };
  const digits = phoneDigits(q);
  const text = { contains: q, mode: "insensitive" as const };
  const person = [{ name: text }, { email: text }, ...(digits ? [{ phone: { contains: digits } }] : [])];
  const [leads, customers, bookings] = await Promise.all([
    prisma.lead.findMany({ where: { OR: person }, orderBy: { createdAt: "desc" }, take: 20, include: { agent: { select: { name: true } } } }),
    prisma.customer.findMany({ where: { OR: person }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.booking.findMany({
      where: {
        OR: [
          ...(/^\d{4,8}$/.test(q) ? [{ launch27Id: q }] : []),
          { customer: { OR: person } },
          { lead: { OR: person } },
        ],
      },
      orderBy: { serviceDate: "desc" },
      take: 20,
      include: { customer: { select: { name: true, phone: true } }, lead: { select: { name: true, phone: true } }, team: { select: { name: true } } },
    }),
  ]);
  return { leads, customers, bookings };
}
