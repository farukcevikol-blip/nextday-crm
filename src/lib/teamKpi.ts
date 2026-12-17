/** Team performance numbers. Pure function so it can be unit-tested. */

export type TeamKpiBooking = {
  id?: string;
  teamId: string | null;
  customerKey: string; // customer id, else lead id, else booking id
  status: "ACTIVE" | "CANCELLED" | "COMPLETED";
  frequency: string | null;
  amount: number | null;
  rating: number | null;
  serviceDate: Date | null;
  createdAt: Date;
  cancelledAt: Date | null;
};

export type TeamKpi = {
  teamId: string;
  jobs: number;
  revenue: number;
  ratings: number;
  avgRating: number | null;
  fiveStars: number;
  lowRatings: number; // 1-3 stars
  cancelledJobs: number;
  recurringEarned: number;
  recurringCancelled: number;
  netRecurring: number;
};

export const isRecurring = (f: string | null) => !!f && !/^one[\s-]?time$/i.test(f.trim());

/** Jobs, revenue and ratings count by service date; recurring customers by when they were booked / cancelled. */
export function computeTeamKpis(teamIds: string[], bookings: TeamKpiBooking[], from: Date, to: Date, now: Date = to): TeamKpi[] {
  // serviceDate is a calendar day (UTC midnight); createdAt / cancelledAt are real times up to now.
  const inRange = (d: Date | null) => !!d && d >= from && d < to;
  const happened = (d: Date | null) => !!d && d >= from && d <= now;
  return teamIds.map((teamId) => {
    const mine = bookings.filter((b) => b.teamId === teamId);
    const jobs = mine.filter((b) => b.status !== "CANCELLED" && inRange(b.serviceDate));
    const rated = jobs.filter((b) => b.rating != null);
    const ratingSum = rated.reduce((s, b) => s + b.rating!, 0);
    const earned = new Set(mine.filter((b) => isRecurring(b.frequency) && b.status !== "CANCELLED" && happened(b.createdAt)).map((b) => b.customerKey));
    const lost = new Set(mine.filter((b) => isRecurring(b.frequency) && b.status === "CANCELLED" && happened(b.cancelledAt)).map((b) => b.customerKey));
    return {
      teamId,
      jobs: jobs.length,
      revenue: Math.round(jobs.reduce((s, b) => s + (b.amount ?? 0), 0) * 100) / 100,
      ratings: rated.length,
      avgRating: rated.length ? Math.round((ratingSum / rated.length) * 10) / 10 : null,
      fiveStars: rated.filter((b) => b.rating === 5).length,
      lowRatings: rated.filter((b) => b.rating! <= 3).length,
      cancelledJobs: mine.filter((b) => b.status === "CANCELLED" && happened(b.cancelledAt)).length,
      recurringEarned: earned.size,
      recurringCancelled: lost.size,
      netRecurring: earned.size - lost.size,
    };
  });
}

export type TeamKpiList = "jobs" | "earned" | "lost" | "cancelled";

/**
 * The bookings behind a number on the Teams page (same rules as computeTeamKpis).
 * Earned / lost list one booking per customer (the latest), like the counts.
 */
export function teamKpiBookings<T extends TeamKpiBooking>(kind: TeamKpiList, bookings: T[], from: Date, to: Date, now: Date = to, teamId?: string): T[] {
  const inRange = (d: Date | null) => !!d && d >= from && d < to;
  const happened = (d: Date | null) => !!d && d >= from && d <= now;
  const mine = bookings.filter((b) => b.teamId != null && (!teamId || b.teamId === teamId));
  const perCustomer = (list: T[], at: (b: T) => Date | null) => {
    const byKey = new Map<string, T>();
    for (const b of list) {
      const key = `${b.teamId}|${b.customerKey}`;
      const old = byKey.get(key);
      if (!old || (at(b)?.getTime() ?? 0) > (at(old)?.getTime() ?? 0)) byKey.set(key, b);
    }
    return [...byKey.values()].sort((a, b) => (at(b)?.getTime() ?? 0) - (at(a)?.getTime() ?? 0));
  };
  switch (kind) {
    case "jobs":
      return mine.filter((b) => b.status !== "CANCELLED" && inRange(b.serviceDate)).sort((a, b) => (b.serviceDate?.getTime() ?? 0) - (a.serviceDate?.getTime() ?? 0));
    case "earned":
      return perCustomer(mine.filter((b) => isRecurring(b.frequency) && b.status !== "CANCELLED" && happened(b.createdAt)), (b) => b.createdAt);
    case "lost":
      return perCustomer(mine.filter((b) => isRecurring(b.frequency) && b.status === "CANCELLED" && happened(b.cancelledAt)), (b) => b.cancelledAt);
    case "cancelled":
      return mine.filter((b) => b.status === "CANCELLED" && happened(b.cancelledAt)).sort((a, b) => (b.cancelledAt?.getTime() ?? 0) - (a.cancelledAt?.getTime() ?? 0));
  }
}
