export interface KpiCall { agentId: string | null; leadId: string | null; durationSec: number }
export interface KpiLead { id: string; agentId: string | null; source: string }
export interface KpiBooking {
  agentId: string | null;
  leadId: string | null;
  amount: number | null;
  status: "ACTIVE" | "CANCELLED" | "COMPLETED";
}

export interface AgentKpi {
  agentId: string;
  calls: number;
  talkMinutes: number;
  leadsHandled: number;
  bookings: number;
  conversionRate: number | null; // bookings (not cancelled) / leads handled
  revenue: number;
  avgTicket: number | null;
  cancelRate: number | null; // cancelled / all bookings
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/**
 * Per-agent KPIs over the given (already date-filtered) records.
 * A lead counts as "handled" by an agent if it is assigned to them or they had a call with it.
 */
export function computeAgentKpis(
  agentIds: string[],
  calls: KpiCall[],
  leads: KpiLead[],
  bookings: KpiBooking[],
): AgentKpi[] {
  return agentIds.map((agentId) => {
    const myCalls = calls.filter((c) => c.agentId === agentId);
    const handled = new Set<string>();
    for (const l of leads) if (l.agentId === agentId) handled.add(l.id);
    for (const c of myCalls) if (c.leadId) handled.add(c.leadId);
    const myBookings = bookings.filter((b) => b.agentId === agentId);
    const kept = myBookings.filter((b) => b.status !== "CANCELLED");
    const cancelled = myBookings.length - kept.length;
    const revenue = kept.reduce((s, b) => s + (b.amount ?? 0), 0);
    return {
      agentId,
      calls: myCalls.length,
      talkMinutes: Math.round(myCalls.reduce((s, c) => s + c.durationSec, 0) / 60),
      leadsHandled: handled.size,
      bookings: kept.length,
      conversionRate: ratio(kept.length, handled.size),
      revenue: Math.round(revenue * 100) / 100,
      avgTicket: kept.length ? Math.round((revenue / kept.length) * 100) / 100 : null,
      cancelRate: ratio(cancelled, myBookings.length),
    };
  });
}

/** Conversion by lead source for one agent (or everyone when agentId is null). */
export function conversionBySource(
  leads: KpiLead[],
  bookings: KpiBooking[],
  agentId: string | null = null,
): Record<string, { leads: number; booked: number; rate: number | null }> {
  const bookedLeads = new Set(
    bookings.filter((b) => b.status !== "CANCELLED" && b.leadId).map((b) => b.leadId as string),
  );
  const out: Record<string, { leads: number; booked: number; rate: number | null }> = {};
  for (const l of leads) {
    if (agentId && l.agentId !== agentId) continue;
    const row = (out[l.source] ??= { leads: 0, booked: 0, rate: null });
    row.leads++;
    if (bookedLeads.has(l.id)) row.booked++;
  }
  for (const row of Object.values(out)) row.rate = ratio(row.booked, row.leads);
  return out;
}
