import { prisma } from "./db";

/** One line address for the geocoder, or null when there is no street. */
export function addressLine(b: { address: string | null; city: string | null; state: string | null; zip: string | null }): string | null {
  const street = b.address?.trim();
  if (!street) return null;
  return [street, b.city?.trim(), [b.state?.trim(), b.zip?.trim()].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/** Reads the first match from a US Census geocoder answer. */
export function parseCensus(json: unknown): { lat: number; lng: number } | null {
  const m = (json as { result?: { addressMatches?: { coordinates?: { x?: number; y?: number } }[] } })?.result?.addressMatches?.[0]?.coordinates;
  return m && typeof m.x === "number" && typeof m.y === "number" ? { lat: m.y, lng: m.x } : null;
}

/** US Census Bureau geocoder: free, no key, US addresses only. */
export async function geocodeAddress(line: string): Promise<{ lat: number; lng: number } | null> {
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(line)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!res.ok) throw new Error(`geocoder ${res.status}`);
  return parseCensus(await res.json());
}

/** Looks up bookings that have an address but no map position yet (each address once). */
export async function geocodeBookings(ids: string[], limit = 80): Promise<void> {
  const rows = await prisma.booking.findMany({
    where: { id: { in: ids } },
    select: { id: true, address: true, city: true, state: true, zip: true, geocodedFor: true },
  });
  const todo = rows
    .map((b) => ({ id: b.id, line: addressLine(b), done: b.geocodedFor }))
    .filter((b): b is { id: string; line: string; done: string | null } => !!b.line && b.line !== b.done)
    .slice(0, limit);
  const queue = [...todo];
  const worker = async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      try {
        const hit = await geocodeAddress(b.line);
        await prisma.booking.update({ where: { id: b.id }, data: { lat: hit?.lat ?? null, lng: hit?.lng ?? null, geocodedAt: new Date(), geocodedFor: b.line } });
      } catch {
        // Geocoder down or slow: try again next time the map opens.
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}
