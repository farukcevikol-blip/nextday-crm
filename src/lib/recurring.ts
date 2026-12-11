import { addDays } from "@/lib/calendar";

/** Weeks between visits for a booking frequency ("Weekly", "Biweekly", "Every 3 Weeks", "Monthly"…); null = one time. */
export function frequencyWeeks(freq: string | null | undefined): number | null {
  const f = (freq ?? "").toLowerCase();
  if (!f || f.includes("one time") || f.includes("onetime")) return null;
  if (f.startsWith("weekly")) return 1;
  if (f.startsWith("biweekly") || f.includes("every 2 weeks") || f.includes("every other")) return 2;
  if (f.startsWith("monthly") || f.includes("every 4 weeks")) return 4; // Launch27 "Monthly" repeats every 4 weeks
  const m = f.match(/every\s+(\d+)\s+weeks?/);
  if (m) return Number(m[1]) || null;
  return null;
}

/**
 * Future visits of a recurring booking that fall in [from, to) (YYYY-MM-DD), after its own date
 * and before `until` (the date of the customer's next real booking, which takes over the series).
 */
export function forecastDates(start: string, weeks: number, from: string, to: string, until?: string | null): string[] {
  const out: string[] = [];
  const step = weeks * 7;
  // Jump close to `from` instead of walking from the start.
  const gap = Math.max(0, Math.floor(daysBetween(start, from) / step));
  let d = addDays(start, Math.max(1, gap) * step);
  for (let i = 0; i < 400 && d < to; i++, d = addDays(d, step)) {
    if (until && d >= until) break;
    if (d >= from) out.push(d);
  }
  return out;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}
