import { prisma } from "@/lib/db";
import { computeTeamKpis } from "@/lib/teamKpi";
import { addDays, dateToDay, dayToDate, label, todayEastern } from "@/lib/calendar";

export const dynamic = "force-dynamic";

const RANGES: [number, string][] = [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"], [365, "Last 12 months"]];
const stars = (n: number) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));
const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

export default async function TeamPerformance({ searchParams }: { searchParams: Promise<{ days?: string; sort?: string }> }) {
  const sp = await searchParams;
  const days = RANGES.some(([d]) => d === Number(sp.days)) ? Number(sp.days) : 30;
  const sort = ["rating", "revenue", "jobs", "recurring"].includes(sp.sort ?? "") ? sp.sort! : "rating";
  const today = todayEastern();
  const from = dayToDate(addDays(today, -days + 1));
  const to = dayToDate(addDays(today, 1)); // through today

  const [teams, rows, feedback] = await Promise.all([
    prisma.team.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.booking.findMany({
      where: { teamId: { not: null }, OR: [{ serviceDate: { gte: from, lt: to } }, { createdAt: { gte: from } }, { cancelledAt: { gte: from } }] },
      select: { id: true, teamId: true, customerId: true, leadId: true, status: true, frequency: true, amount: true, rating: true, serviceDate: true, createdAt: true, cancelledAt: true },
    }),
    prisma.booking.findMany({
      where: { teamId: { not: null }, rating: { not: null }, ratedAt: { gte: from } },
      orderBy: { ratedAt: "desc" },
      take: 12,
      include: { team: true, customer: true, lead: true },
    }),
  ]);
  const kpis = computeTeamKpis(
    teams.map((t) => t.id),
    rows.map((b) => ({ ...b, customerKey: b.customerId ?? b.leadId ?? b.id, amount: b.amount == null ? null : Number(b.amount) })),
    from,
    to,
    new Date(),
  ).sort((a, b) =>
    sort === "revenue" ? b.revenue - a.revenue
    : sort === "jobs" ? b.jobs - a.jobs
    : sort === "recurring" ? b.netRecurring - a.netRecurring
    : (b.avgRating ?? -1) - (a.avgRating ?? -1) || b.ratings - a.ratings,
  );
  const team = new Map(teams.map((t) => [t.id, t]));
  const total = kpis.reduce(
    (s, k) => ({ jobs: s.jobs + k.jobs, revenue: s.revenue + k.revenue, ratings: s.ratings + k.ratings, sum: s.sum + (k.avgRating ?? 0) * k.ratings, earned: s.earned + k.recurringEarned, lost: s.lost + k.recurringCancelled }),
    { jobs: 0, revenue: 0, ratings: 0, sum: 0, earned: 0, lost: 0 },
  );
  const avg = total.ratings ? Math.round((total.sum / total.ratings) * 10) / 10 : null;
  const link = (o: Record<string, string | number>) => `/teams/performance?${new URLSearchParams({ days: String(days), sort, ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) })}`;
  const SortTh = ({ k, children }: { k: string; children: React.ReactNode }) => (
    <th style={{ textAlign: "right" }}><a href={link({ sort: k })} style={{ color: sort === k ? "var(--brand-dark)" : "inherit" }}>{children}{sort === k ? " ▾" : ""}</a></th>
  );

  return (
    <>
      <h1>Teams</h1>
      <div className="pills">
        <a href="/teams/performance" className="active">Performance</a>
        <a href="/teams">Manage teams</a>
      </div>
      <div className="pills">
        {RANGES.map(([d, l]) => <a key={d} href={link({ days: d })} className={days === d ? "active" : ""}>{l}</a>)}
      </div>

      <div className="stats">
        <div className="stat"><div className="label">Jobs done</div><div className="value">{total.jobs}</div></div>
        <div className="stat"><div className="label">Revenue</div><div className="value">{usd(total.revenue)}</div></div>
        <div className="stat"><div className="label">Avg rating ({total.ratings})</div><div className="value">{avg ?? "–"} {avg && <span className="stars" style={{ fontSize: 18 }}>{stars(avg)}</span>}</div></div>
        <div className="stat"><div className="label">Recurring customers earned</div><div className="value" style={{ color: "var(--brand-dark)" }}>+{total.earned}</div></div>
        <div className="stat"><div className="label">Recurring customers cancelled</div><div className="value" style={{ color: "#b42318" }}>−{total.lost}</div></div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Team</th>
            <SortTh k="rating">Rating</SortTh>
            <th style={{ textAlign: "right" }}>5★ / ≤3★</th>
            <SortTh k="jobs">Jobs</SortTh>
            <SortTh k="revenue">Revenue</SortTh>
            <th style={{ textAlign: "right" }}>Recurring +</th>
            <th style={{ textAlign: "right" }}>Recurring −</th>
            <SortTh k="recurring">Net</SortTh>
            <th style={{ textAlign: "right" }}>Cancelled</th>
          </tr>
        </thead>
        <tbody>
          {kpis.map((k) => {
            const t = team.get(k.teamId)!;
            return (
              <tr key={k.teamId}>
                <td style={{ whiteSpace: "nowrap" }}><span className="team-dot" style={{ background: t.color }}>{t.name[0]}</span>{t.name}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  {k.avgRating != null ? <><strong>{k.avgRating.toFixed(1)}</strong> <span className="stars">{stars(k.avgRating)}</span> <span className="muted-s">({k.ratings})</span></> : <span className="muted-s">no ratings</span>}
                </td>
                <td style={{ textAlign: "right" }}>{k.ratings ? <>{k.fiveStars} / <span style={{ color: k.lowRatings ? "#b42318" : undefined }}>{k.lowRatings}</span></> : "–"}</td>
                <td style={{ textAlign: "right" }}>{k.jobs}</td>
                <td style={{ textAlign: "right" }}>{usd(k.revenue)}</td>
                <td style={{ textAlign: "right", color: k.recurringEarned ? "var(--brand-dark)" : undefined }}>{k.recurringEarned ? `+${k.recurringEarned}` : 0}</td>
                <td style={{ textAlign: "right", color: k.recurringCancelled ? "#b42318" : undefined }}>{k.recurringCancelled ? `−${k.recurringCancelled}` : 0}</td>
                <td style={{ textAlign: "right", fontWeight: 700, color: k.netRecurring > 0 ? "var(--brand-dark)" : k.netRecurring < 0 ? "#b42318" : undefined }}>{k.netRecurring > 0 ? `+${k.netRecurring}` : k.netRecurring}</td>
                <td style={{ textAlign: "right" }}>{k.cancelledJobs}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>Latest customer feedback</h2>
      {feedback.length === 0 ? (
        <p className="muted-s">No ratings yet. Open a booking and use “Customer rating” after the cleaning.</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }}>
          {feedback.map((b) => (
            <a key={b.id} href={`/bookings/${b.id}`} className="card" style={{ margin: 0, color: "inherit", textDecoration: "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="stars" style={{ fontSize: 18 }}>{stars(b.rating!)}</span>
                <span className="muted-s">{b.serviceDate ? label(dateToDay(b.serviceDate), { month: "short", day: "numeric" }) : ""}</span>
              </div>
              <div style={{ margin: "6px 0" }}>{b.ratingComment ?? <span className="muted-s">No comment</span>}</div>
              <div className="muted-s">{(b.customer ?? b.lead)?.name ?? "Customer"} · <span style={{ color: b.team?.color }}>■</span> {b.team?.name}</div>
            </a>
          ))}
        </div>
      )}
      <p className="muted-s" style={{ marginTop: 18 }}>
        Counts bookings that have a team in the CRM. Recurring = any frequency other than One Time. Earned = new recurring bookings in the period; cancelled = recurring bookings cancelled in the period.
      </p>
    </>
  );
}
