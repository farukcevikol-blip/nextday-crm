import { prisma } from "@/lib/db";
import { addDays, isDate, label, timeSlots, todayEastern, weekDays } from "@/lib/calendar";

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

      {teams.length === 0 ? (
        <div className="card">
          No teams yet. <a href="/teams">Add your cleaning teams</a> and they will show up here as columns.
        </div>
      ) : view === "day" ? (
        <div className="sched-wrap"><DayGrid teams={teams} /></div>
      ) : (
        <div className="sched-wrap"><WeekGrid teams={teams} days={days} today={today} hrefDay={(d) => href(d, "day")} /></div>
      )}
    </>
  );
}

type TeamRow = { id: string; name: string; color: string; members: { name: string }[] };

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

function DayGrid({ teams }: { teams: TeamRow[] }) {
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
            {teams.map((t) => <td key={t.id} className="slot" />)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WeekGrid({ teams, days, today, hrefDay }: { teams: TeamRow[]; days: string[]; today: string; hrefDay: (d: string) => string }) {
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
              <td key={d} className="slot" style={{ height: 90, background: d === today ? "#f6fcf8" : undefined }} />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
