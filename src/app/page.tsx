import { prisma } from "@/lib/db";
import { computeAgentKpis, conversionBySource } from "@/lib/kpi";

export const dynamic = "force-dynamic";

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const usd = (v: number | null) => (v === null ? "–" : `$${v.toLocaleString("en-US")}`);
const cell = { padding: "6px 12px", borderBottom: "1px solid #eee", textAlign: "right" as const };

export default async function KpiPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const days = Math.min(Math.max(Number((await searchParams).days ?? 7) || 7, 1), 365);
  const since = new Date(Date.now() - days * 864e5);

  const [agents, calls, leads, bookings] = await Promise.all([
    prisma.agent.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    // Missed queue rings are not counted as an agent's calls; outbound attempts are.
    prisma.call.findMany({ where: { startedAt: { gte: since }, OR: [{ answered: true }, { direction: "outbound" }] } }),
    prisma.lead.findMany({ where: { createdAt: { gte: since } } }),
    prisma.booking.findMany({ where: { createdAt: { gte: since } } }),
  ]);
  const b = bookings.map((x) => ({ ...x, amount: x.amount === null ? null : Number(x.amount) }));
  const kpis = computeAgentKpis(agents.map((a) => a.id), calls, leads, b)
    .sort((x, y) => (y.conversionRate ?? -1) - (x.conversionRate ?? -1));
  const name = new Map(agents.map((a) => [a.id, a.name]));
  const bySource = conversionBySource(leads, b);

  return (
    <>
      <h1>Agent performance, last {days} days</h1>
      <p>
        <a href="/?days=1">Today</a> · <a href="/?days=7">7 days</a> · <a href="/?days=30">30 days</a>
      </p>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            {["Agent", "Conversion", "Bookings", "Revenue", "Avg ticket", "Leads", "Calls", "Talk min", "Cancel rate"].map((h) => (
              <th key={h} style={{ ...cell, textAlign: h === "Agent" ? "left" : "right" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {kpis.map((k) => (
            <tr key={k.agentId}>
              <td style={{ ...cell, textAlign: "left" }}>{name.get(k.agentId)}</td>
              <td style={cell}><strong>{pct(k.conversionRate)}</strong></td>
              <td style={cell}>{k.bookings}</td>
              <td style={cell}>{usd(k.revenue)}</td>
              <td style={cell}>{usd(k.avgTicket)}</td>
              <td style={cell}>{k.leadsHandled}</td>
              <td style={cell}>{k.calls}</td>
              <td style={cell}>{k.talkMinutes}</td>
              <td style={cell}>{pct(k.cancelRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Conversion by lead source</h2>
      <table style={{ borderCollapse: "collapse" }}>
        <tbody>
          {Object.entries(bySource).map(([src, r]) => (
            <tr key={src}>
              <td style={{ ...cell, textAlign: "left" }}>{src}</td>
              <td style={cell}>{r.booked} / {r.leads}</td>
              <td style={cell}>{pct(r.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
