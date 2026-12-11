import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { dateToDay, label, minutesLabel } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";
import { parseRange } from "@/lib/dateRange";
import { RangeForm } from "@/components/RangeForm";

export const dynamic = "force-dynamic";

const RANGES: [number, string][] = [[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]];

/** New-customer bookings an agent made in the dashboard period (same rule as the dashboard: by booking created date, lead required). */
export default async function AgentBookings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ days?: string; from?: string; to?: string }> }) {
  const { id } = await params;
  const range = parseRange(await searchParams);
  const { since, until, days, qs } = range;
  const agent = id === "all" ? null : await prisma.agent.findUnique({ where: { id } });
  if (id !== "all" && !agent) notFound();
  const rows = await prisma.booking.findMany({
    where: { createdAt: { gte: since, lt: until }, leadId: { not: null }, ...(agent ? { agentId: agent.id } : {}) },
    orderBy: { createdAt: "desc" },
    include: { lead: true, customer: true, team: true, agent: true, quote: { select: { id: true, service: true } } },
  });
  const kept = rows.filter((b) => b.status !== "CANCELLED");
  const revenue = kept.reduce((s, b) => s + Number(b.amount ?? 0), 0);
  const title = agent ? agent.name : "All agents";

  return (
    <>
      <h1>
        <a href={`/?${qs}`} style={{ color: "inherit" }}>Dashboard</a>
        <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: 20 }}> / {title} · Bookings</span>
      </h1>
      <div className="range-bar">
        <div className="pills">
          {RANGES.map(([d, l]) => <a key={d} href={`/agents/${id}/bookings?days=${d}`} className={days === d ? "active" : ""}>{l}</a>)}
        </div>
        <RangeForm action={`/agents/${id}/bookings`} from={range.from} to={range.to} />
      </div>
      <div className="stats">
        <div className="stat"><div className="label">Bookings</div><div className="value">{kept.length}</div></div>
        <div className="stat"><div className="label">Revenue</div><div className="value">${revenue.toLocaleString("en-US")}</div></div>
        <div className="stat"><div className="label">Avg ticket</div><div className="value">{kept.length ? `$${Math.round(revenue / kept.length)}` : "–"}</div></div>
        <div className="stat"><div className="label">Cancelled</div><div className="value">{rows.length - kept.length}</div></div>
      </div>
      <table>
        <thead>
          <tr><th>Booked on</th><th>Customer</th><th>Service date</th><th>Service</th><th>Team</th>{!agent && <th>Agent</th>}<th>Total</th><th>Status</th><th>From</th></tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const who = b.customer ?? b.lead;
            return (
              <tr key={b.id}>
                <td style={{ whiteSpace: "nowrap" }}><a href={`/bookings/${b.id}`}>{b.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}</a></td>
                <td>
                  {b.customerId ? <a href={`/customers/${b.customerId}`}>{who?.name ?? "–"}</a> : who?.name ?? "–"}
                  {who?.phone && <div className="muted-s">{formatPhone(who.phone)}</div>}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {b.serviceDate ? label(dateToDay(b.serviceDate), { weekday: "short", month: "short", day: "numeric" }) : "–"}
                  {b.startMin != null && <div className="muted-s">{minutesLabel(b.startMin)}</div>}
                </td>
                <td>{b.package ?? b.serviceType ?? b.quote?.service ?? "–"}<div className="muted-s">{b.frequency ?? ""}</div></td>
                <td>{b.team?.name ?? "–"}</td>
                {!agent && <td>{b.agent?.name ?? "–"}</td>}
                <td style={{ fontWeight: 600 }}>{b.amount != null ? `$${Number(b.amount).toFixed(2)}` : "–"}</td>
                <td><span className={`badge ${b.status === "CANCELLED" ? "LOST" : "BOOKED"}`}>{b.status.toLowerCase()}</span></td>
                <td className="muted-s">{b.launch27Id ? (b.createdBy === "crm" ? "CRM + Launch27" : "Launch27") : "CRM"}</td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={9}>No bookings in this period.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
