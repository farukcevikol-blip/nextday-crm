import type { Prisma } from "@prisma/client";
import { addDays, dayToDate, todayEastern, weekDays } from "@/lib/calendar";

export const FILTERS = [
  { value: "all", label: "All Active Bookings" },
  { value: "today", label: "Today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "week", label: "This Week" },
  { value: "unassigned", label: "No Team Assigned" },
] as const;

/** Where-clause for the Bookings list (active or cancelled, plus the dropdown filter). */
export function bookingWhere(view: string, filter: string): Prisma.BookingWhereInput {
  const today = todayEastern();
  if (view === "cancelled") return { status: "CANCELLED" };
  const base: Prisma.BookingWhereInput = { status: "ACTIVE", OR: [{ serviceDate: { gte: dayToDate(today) } }, { serviceDate: null }] };
  switch (filter) {
    case "today":
      return { status: "ACTIVE", serviceDate: dayToDate(today) };
    case "tomorrow":
      return { status: "ACTIVE", serviceDate: dayToDate(addDays(today, 1)) };
    case "week":
      return { status: "ACTIVE", serviceDate: { gte: dayToDate(today), lt: dayToDate(addDays(weekDays(today)[0], 7)) } };
    case "unassigned":
      return { ...base, teamId: null };
    default:
      return base;
  }
}
