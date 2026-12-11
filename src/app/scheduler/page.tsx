import { prisma } from "@/lib/db";
import { frequencyWeeks, forecastDates } from "@/lib/recurring";
import { addDays, dateToDay, dayToDate, isDate, label, minutesLabel, timeSlots, todayEastern, weekDays } from "@/lib/calendar";

export const dynamic = "force-dynamic";

type View = "day" | "week";

export default async function SchedulerPage({ searchParams }: { searchParams: Promise<{ date?: string; view?: string }> }) {
  const sp = await searchParams;
  const today = todayEastern();
  const date = isDate(sp.date) ? sp.date : today;
  const view: View = sp.view === "week" ? "week" : "day";
  const teams = await prisma.team.findMany({
    where: { active: true },
    include: { members: { orderBy: { name: "asc" } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const from = view === "week" ? weekDays(date)[0] : date;
  const to = addDays(from, view === "week" ? 7 : 1);
  const rows = await prisma.booking.findMany({
    where: { serviceDate: { gte: dayToDate(from), lt: dayToDate(to) }, status: { not: "CANCELLED" } },
    include: { lead: { select: { name: true, phone: true } }, customer: { select: { name: true, phone: true } }, quote: { select: { id: true, service: true } } },
    orderBy: { startMin: "asc" },
  });
  const jobs: Job[] = rows.map((b) => ({
    id: b.id,
    day: dateToDay(b.serviceDate!),
    teamId: b.teamId ?? NO_TEAM,
    startMin: b.startMin ?? 6 * 60,
    durationMin: b.durationMin ?? 120,
    title: b.lead?.name ?? b.customer?.name ?? b.lead?.phone ?? b.customer?.phone ?? "Customer",
    service: b.package ?? b.serviceType ?? b.quote?.service ?? null,
    href: `/bookings/${b.id}`,
  }));
  jobs.push(...(await recurringJobs(from, to)));
  jobs.sort((a, b) => a.startMin - b.startMin);
  const withNone: TeamRow[] = jobs.some((j) => j.teamId === NO_TEAM)
    ? [{ id: NO_TEAM, name: "Not assigned", color: "#98a2b3", members: [] }, ...teams]
    : teams;
  // Day view: teams with work that day come first, so nobody has to scroll sideways to find a job.
  const busy = new Set(jobs.map((j) => j.teamId));
  const allTeams = view === "day" ? [...withNone.filter((t) => busy.has(t.id)), ...withNone.filter((t) => !busy.has(t.id))] : withNone;

  const step = view === "week" ? 7 : 1;
  const href = (d: string, v: View = view) => `/scheduler?view=${v}&date=${d}`;
  const days = weekDays(date);
  const title =
    view === "day"
      ? label(date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })
      : `${label(days[0], { month: "short", day: "numeric" })} – ${label(days[6], { month: "short", day: "numeric", year: "numeric" })}`;

  return (
    <>
      <h1>Scheduler</h1>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        <div className="pills" style={{ margin: 0 }}>
          <a href={href(addDays(date, -step))} aria-label="Previous">‹</a>
          <a href={href(today)} className={date === today ? "active" : ""}>Today</a>
          <a href={href(addDays(date, step))} aria-label="Next">›</a>
        </div>
        <strong style={{ fontSize: 17, marginLeft: 6 }}>{title}</strong>
        <form style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
          <input type="hidden" name="view" value={view} />
          <input type="date" name="date" defaultValue={date} />
          <button>Go</button>
        </form>
        <div className="pills" style={{ margin: 0 }}>
          <a href={href(date, "day")} className={view === "day" ? "active" : ""}>Day</a>
          <a href={href(date, "week")} className={view === "week" ? "active" : ""}>Week</a>
        </div>
      </div>

      {allTeams.length === 0 ? (
        <div className="card">
          No teams yet. <a href="/teams">Add your cleaning teams</a> and they will show up here as columns.
        </div>
      ) : view === "day" ? (
        <div className="sched-wrap"><DayGrid teams={allTeams} jobs={jobs} /></div>
      ) : (
        <div className="sched-wrap"><WeekGrid teams={allTeams} jobs={jobs} days={days} today={today} hrefDay={(d) => href(d, "day")} /></div>
      )}
    </>
  );
}

type TeamRow = { id: string; name: string; color: string; members: { name: string }[] };
type Job = { id: string; day: string; teamId: string; startMin: number; durationMin: number; title: string; service: string | null; href: string | null; repeat?: boolean };

/** Upcoming visits of weekly / biweekly / … bookings, like Launch27's forecasted recurring bookings. */
async function recurringJobs(from: string, to: string): Promise<Job[]> {
  const series = await prisma.booking.findMany({
    where: { serviceDate: { lt: dayToDate(to) }, status: { not: "CANCELLED" }, frequency: { not: null } },
    include: { lead: { select: { name: true, phone: true } }, customer: { select: { name: true, phone: true } } },
  });
  const recurring = series.filter((b) => b.serviceDate && frequencyWeeks(b.frequency));
  if (!recurring.length) return [];
  // A later real booking of the same customer takes over the series from its date on.
  const customerIds = [...new Set(recurring.map((b) => b.customerId).filter((x): x is string => !!x))];
  const leadIds = [...new Set(recurring.map((b) => b.leadId).filter((x): x is string => !!x))];
  const others = await prisma.booking.findMany({
    where: { status: { not: "CANCELLED" }, serviceDate: { not: null }, OR: [{ customerId: { in: customerIds } }, { leadId: { in: leadIds } }] },
    select: { id: true, customerId: true, leadId: true, serviceDate: true },
  });
  const out: Job[] = [];
  for (const b of recurring) {
    const start = dateToDay(b.serviceDate!);
    const next = others
      .filter((o) => o.id !== b.id && ((b.customerId && o.customerId === b.customerId) || (b.leadId && o.leadId === b.leadId)))
      .map((o) => dateToDay(o.serviceDate!))
      .filter((d) => d > start)
      .sort()[0];
    for (const day of forecastDates(start, frequencyWeeks(b.frequency)!, from, to, next)) {
      out.push({
        id: `${b.id}:${day}`,
        day,
        teamId: b.teamId ?? NO_TEAM,
        startMin: b.startMin ?? 6 * 60,
        durationMin: b.durationMin ?? 120,
        title: b.lead?.name ?? b.customer?.name ?? b.lead?.phone ?? b.customer?.phone ?? "Customer",
        service: b.frequency,
        href: `/bookings/${b.id}`,
        repeat: true,
      });
    }
  }
  return out;
}
const NO_TEAM = "__none";
const ROW = 28; // px, must match .sched td height
const FIRST = 6 * 60;

function JobBlock({ j, color }: { j: Job; color: string }) {
  const height = Math.max(1, j.durationMin / 30) * ROW - 3;
  const time = `${minutesLabel(j.startMin)} – ${minutesLabel(j.startMin + j.durationMin)}`;
  return (
    <a href={j.href ?? "#"} className={`sched-job${j.repeat ? " repeat" : ""}`} style={{ height, background: `${color}26`, borderLeft: `3px solid ${color}` }} title={`${j.title} · ${time}${j.repeat ? " · recurring" : ""}`}>
      <strong>{j.repeat ? "↻ " : ""}{j.title}</strong>
      {time}
      {j.service && <div>{j.service}</div>}
    </a>
  );
}

function TeamHead({ t }: { t: TeamRow }) {
  return (
    <div style={{ textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text)", fontSize: 13, textTransform: "none", letterSpacing: 0 }}>
        <span style={{ width: 10, height: 10, borderRadius: 3, background: t.color, flex: "none" }} />
        {t.name}
      </div>
      <div style={{ fontWeight: 400, fontSize: 11, textTransform: "none", letterSpacing: 0, marginTop: 2, whiteSpace: "normal" }}>
        {t.members.map((m) => m.name).join(", ")}
      </div>
    </div>
  );
}

function DayGrid({ teams, jobs }: { teams: TeamRow[]; jobs: Job[] }) {
  // Each job is drawn in the cell of the half hour it starts in.
  const at = (teamId: string, i: number) =>
    jobs.filter((j) => j.teamId === teamId && Math.max(0, Math.floor((j.startMin - FIRST) / 30)) === i);
  const slots = timeSlots(6, 20);
  return (
    <table className="sched" style={{ width: Math.max(100, 80 + teams.length * 120) > 1000 ? 80 + teams.length * 120 : "100%" }}>
      <thead>
        <tr>
          <th style={{ width: 80 }} className="time-head" />
          {teams.map((t) => (
            <th key={t.id} style={{ borderTop: `3px solid ${t.color}`, width: 120 }}>
              <TeamHead t={t} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {slots.map((s, i) => (
          <tr key={s} className={i % 2 ? "half" : "hour"}>
            <td className="time">{i % 2 ? "" : s}</td>
            {teams.map((t) => (
              <td key={t.id} className="slot">
                {at(t.id, i).map((j) => <JobBlock key={j.id} j={j} color={t.color} />)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WeekGrid({ teams, jobs, days, today, hrefDay }: { teams: TeamRow[]; jobs: Job[]; days: string[]; today: string; hrefDay: (d: string) => string }) {
  return (
    <table className="sched">
      <thead>
        <tr>
          <th style={{ width: 200 }}>Team</th>
          {days.map((d) => (
            <th key={d} style={d === today ? { color: "var(--brand-dark)", background: "var(--brand-soft)" } : undefined}>
              <a href={hrefDay(d)} style={{ color: "inherit" }}>{label(d, { weekday: "short", month: "numeric", day: "numeric" })}</a>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {teams.map((t) => (
          <tr key={t.id}>
            <td style={{ borderLeft: `3px solid ${t.color}` }}>
              <TeamHead t={t} />
            </td>
            {days.map((d) => (
              <td key={d} className="slot" style={{ height: 90, verticalAlign: "top", background: d === today ? "#f6fcf8" : undefined }}>
                {jobs.filter((j) => j.teamId === t.id && j.day === d).map((j) => (
                  <a key={j.id} href={j.href ?? "#"} className={`sched-chip${j.repeat ? " repeat" : ""}`} style={{ background: `${t.color}26`, borderLeft: `3px solid ${t.color}` }}>
                    {minutesLabel(j.startMin)} {j.repeat ? "↻ " : ""}{j.title}
                  </a>
                ))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
