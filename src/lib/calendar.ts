/** Plain-date helpers for the scheduler. Dates are "YYYY-MM-DD" strings in Eastern time. */

export function todayEastern(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now); // en-CA gives YYYY-MM-DD
}

export function isDate(s: string | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing `date`. */
export function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

export function weekDays(date: string): string[] {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function label(date: string, opts: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

/** Half-hour slots from `startHour` to `endHour` (exclusive), e.g. ["7:00 AM", "7:30 AM", ...]. */
export function timeSlots(startHour = 7, endHour = 19): string[] {
  const out: string[] = [];
  for (let h = startHour; h < endHour; h++) {
    for (const m of [0, 30]) {
      const hh = ((h + 11) % 12) + 1;
      out.push(`${hh}:${m === 0 ? "00" : "30"} ${h < 12 ? "AM" : "PM"}`);
    }
  }
  return out;
}

/** 540 -> "9:00 AM" */
export function minutesLabel(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Half-hour start times as [minutes, label] from startHour to endHour (exclusive). */
export function startTimes(startHour = 6, endHour = 20): [number, string][] {
  const out: [number, string][] = [];
  for (let m = startHour * 60; m < endHour * 60; m += 30) out.push([m, minutesLabel(m)]);
  return out;
}

/** Date (YYYY-MM-DD) as stored in Booking.serviceDate (UTC midnight). */
export const dayToDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const dateToDay = (d: Date) => d.toISOString().slice(0, 10);
