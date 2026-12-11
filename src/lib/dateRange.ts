import { addDays, isDate, todayEastern } from "@/lib/calendar";

/** UTC instant of midnight Eastern time on a YYYY-MM-DD day (handles daylight saving). */
export function easternMidnight(day: string): Date {
  const guess = new Date(`${day}T05:00:00Z`); // midnight EST
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(guess));
  return hour === 0 ? guess : new Date(guess.getTime() - hour * 36e5); // EDT: 1am at 05:00Z → 04:00Z
}

export type Range = { since: Date; until: Date; days: number | null; from: string | null; to: string | null; qs: string };

/** ?days=N (rolling) or ?from=YYYY-MM-DD&to=YYYY-MM-DD (Eastern days, both included). */
export function parseRange(sp: { days?: string; from?: string; to?: string }, now = new Date()): Range {
  if (isDate(sp.from) || isDate(sp.to)) {
    let from = isDate(sp.from) ? sp.from : sp.to!;
    let to = isDate(sp.to) ? sp.to : todayEastern(now);
    if (from > to) [from, to] = [to, from];
    return { since: easternMidnight(from), until: easternMidnight(addDays(to, 1)), days: null, from, to, qs: `from=${from}&to=${to}` };
  }
  const days = Math.min(Math.max(Number(sp.days ?? 7) || 7, 1), 365);
  // Calendar days in New York time: "Today" starts at midnight Eastern, "Last 7 days" = today + the 6 days before.
  const start = addDays(todayEastern(now), -(days - 1));
  return { since: easternMidnight(start), until: now, days, from: null, to: null, qs: `days=${days}` };
}
