import { prisma } from "@/lib/db";
import { computeTeamKpis, teamKpiBookings, type TeamKpiList } from "@/lib/teamKpi";
import { minutesLabel } from "@/lib/calendar";
import { addDays, dateToDay, dayToDate, label, todayEastern } from "@/lib/calendar";

export const dynamic = "force-dynamic";

const RANGES: [number, string][] = [[7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"], [365, "Last 12 months"]];
const stars = (n: number) => "★".repeat(Math.round(n)) + "☆".repeat(5 - Math.round(n));
const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

export default async function TeamPerformance({ searchParams }: { searchParams: Promise<{ days?: string; sort?: string; list?: string; team?: string }> }) {
  const sp = await searchParams;
  const days = RANGES.some(([d]) => d === Number(sp.days)) ? Number(sp.days) : 30;
  const sort = ["rating", "revenue", "jobs", "recurring"].includes(sp.sort ?? "") ? sp.sort! : "rating";
  const list = (["jobs", "earned", "lost", "cancelled"] as const).find((x) => x === sp.list) as TeamKpiList | undefined;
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
  const kpiRows = rows.map((b) => ({ ...b, customerKey: b.customerId ?? b.leadId ?? b.id, amount: b.amount == null ? null : Number(b.amount) }));
  const listed = list ? teamKpiBookings(list, kpiRows.filter((b) => teams.some((t) => t.id === b.teamId)), from, to, new Date(), sp.team) : [];
  const details = listed.length
    ? new Map(
        (await prisma.booking.findMany({ where: { id: { in: listed.map((b) => b.id) } }, include: { customer: true, lead: true, agent: true } })).map((b) => [b.id, b]),
      )
    : new Map();
  const kpis = computeTeamKpis(
    teams.map((t) => t.id),
    kpiRows,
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
  const open = (l: TeamKpiList, teamId?: string) => link({ list: l, ...(teamId ? { team: teamId } : {}) }) + "#list";
  const LIST_TITLE: Record<TeamKpiList, string> = {
    jobs: "Jobs done",
    earned: "New recurring customers",
    lost: "Recurring customers who cancelled",
    cancelled: "Cancelled bookings",
  };
  const fmtDay = (d: Date | null) => (d ? label(dateToDay(d), { month: "short", day: "numeric", year: "numeric" }) : "–");
  const fmtTime = (d: Date | null) => (d ? d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–");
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
        <a href={open("jobs")} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Jobs done</div><div className="value">{total.jobs}</div></a>
        <div className="stat"><div className="label">Revenue</div><div className="value">{usd(total.revenue)}</div></div>
        <div className="stat"><div className="label">Avg rating ({total.ratings})</div><div className="value">{avg ?? "–"} {avg && <span className="stars" style={{ fontSize: 18 }}>{stars(avg)}</span>}</div></div>
        <a href={open("earned")} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Recurring customers earned</div><div className="value" style={{ color: "var(--brand-dark)" }}>+{total.earned}</div></a>
        <a href={open("lost")} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Recurring customers cancelled</div><div className="value" style={{ color: "var(--danger)" }}>−{total.lost}</div></a>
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
                <td style={{ textAlign: "right" }}>{k.ratings ? <>{k.fiveStars} / <span style={{ color: k.lowRatings ? "var(--danger)" : undefined }}>{k.lowRatings}</span></> : "–"}</td>
                <td style={{ textAlign: "right" }}>{k.jobs ? <a href={open("jobs", k.teamId)}>{k.jobs}</a> : 0}</td>
                <td style={{ textAlign: "right" }}>{usd(k.revenue)}</td>
                <td style={{ textAlign: "right", color: k.recurringEarned ? "var(--brand-dark)" : undefined }}>{k.recurringEarned ? <a href={open("earned", k.teamId)} style={{ color: "inherit" }}>+{k.recurringEarned}</a> : 0}</td>
                <td style={{ textAlign: "right", color: k.recurringCancelled ? "var(--danger)" : undefined }}>{k.recurringCancelled ? <a href={open("lost", k.teamId)} style={{ color: "inherit" }}>−{k.recurringCancelled}</a> : 0}</td>
                <td style={{ textAlign: "right", fontWeight: 700, color: k.netRecurring > 0 ? "var(--brand-dark)" : k.netRecurring < 0 ? "var(--danger)" : undefined }}>{k.netRecurring > 0 ? `+${k.netRecurring}` : k.netRecurring}</td>
                <td style={{ textAlign: "right" }}>{k.cancelledJobs ? <a href={open("cancelled", k.teamId)}>{k.cancelledJobs}</a> : 0}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {list && (
        <div id="list" className="card" style={{ marginTop: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ margin: 0 }}>
              {LIST_TITLE[list]}{sp.team && team.get(sp.team) ? ` · ${team.get(sp.team)!.name}` : ""} ({listed.length})
            </h2>
            <a href={link({})}>Close ✕</a>
          </div>
          {listed.length === 0 ? (
            <p className="muted-s">None in this period.</p>
          ) : (
            <table style={{ marginTop: 10 }}>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Team</th>
                  <th>Frequency</th>
                  <th>{list === "jobs" ? "Service date" : list === "earned" ? "Booked on" : "Cancelled on"}</th>
                  {list !== "jobs" && <th>Service date</th>}
                  <th>Booked by</th>
                  <th style={{ textAlign: "right" }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((r) => {
                  const b = details.get(r.id);
                  const who = b?.customer ?? b?.lead;
                  const t = r.teamId ? team.get(r.teamId) : undefined;
                  return (
                    <tr key={r.id}>
                      <td><a href={`/bookings/${r.id}`}>{who?.name ?? "Customer"}</a></td>
                      <td style={{ whiteSpace: "nowrap" }}><span style={{ color: t?.color }}>■</span> {t?.name ?? "–"}</td>
                      <td>{r.frequency ?? "–"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {list === "jobs" ? <>{fmtDay(r.serviceDate)}{b?.startMin != null ? `, ${minutesLabel(b.startMin)}` : ""}</> : fmtTime(list === "earned" ? r.createdAt : r.cancelledAt)}
                      </td>
                      {list !== "jobs" && <td style={{ whiteSpace: "nowrap" }}>{fmtDay(r.serviceDate)}</td>}
                      <td>{b?.agent?.name ?? "–"}</td>
                      <td style={{ textAlign: "right" }}>{r.amount != null ? `$${r.amount.toFixed(2)}` : "–"}{b?.cancelFee != null ? <span className="muted-s"> (fee ${Number(b.cancelFee).toFixed(2)})</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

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
