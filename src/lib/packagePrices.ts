import { prisma } from "@/lib/db";

/** Middle value of a list (the "usual" price; a few odd discounts don't move it). */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Usual service price per "<package>|<frequency>" from bookings of the last 6 months. */
export async function usualPackagePrices(): Promise<Record<string, number>> {
  const since = new Date(Date.now() - 183 * 864e5);
  const rows = await prisma.booking.findMany({
    where: { package: { not: null }, servicePrice: { gt: 0 }, serviceDate: { gte: since }, status: { not: "CANCELLED" } },
    select: { package: true, frequency: true, servicePrice: true },
  });
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const k = `${r.package}|${r.frequency ?? "One Time"}`;
    groups.set(k, [...(groups.get(k) ?? []), Number(r.servicePrice)]);
  }
  const out: Record<string, number> = {};
  for (const [k, xs] of groups) {
    const m = median(xs);
    if (m != null) out[k] = Math.round(m);
  }
  return out;
}
