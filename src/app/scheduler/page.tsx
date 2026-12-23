import { prisma } from "@/lib/db";
import { DateJump } from "@/components/DateJump";
import { BookingMap, type MapPoint } from "@/components/BookingMap";
import { geocodeBookings } from "@/lib/geocode";
import { JobModal, type JobDetail } from "@/components/JobModal";
import { formatPhone } from "@/lib/phone";
import { frequencyWeeks, forecastDates } from "@/lib/recurring";
import { addDays, dateToDay, dayToDate, isDate, label, minutesLabel, timeSlots, todayEastern, weekDays } from "@/lib/calendar";

type GridProps = { teams: TeamRow[]; jobs: Job[]; days: string[]; today: string; hrefDay: (d: string) => string; teamOf: Map<string, TeamRow> };

export const dynamic = "force-dynamic";
// The map looks up new addresses the first time it opens.
export const maxDuration = 60;

type View = "day" | "week" | "month";
type Layout = "normal" | "vertical" | "horizontal" | "map";
const DEFAULT_LAYOUT: Record<View, Layout> = { day: "vertical", week: "horizontal", month: "normal" };

/** All days of the month containing `date`. */
function monthDays(date: string): string[] {
  const first = `${date.slice(0, 7)}-01`;
  const out: string[] = [];
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) out.push(d);
  return out;
}
function addMonths(date: string, n: number): string {
  const [y, m] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return t.toISOString().slice(0, 10);
}

export default async function SchedulerPage({ searchParams }: { searchParams: Promise<{ date?: string; view?: string; layout?: string }> }) {
  const sp = await searchParams;
  const today = todayEastern();
  const date = isDate(sp.date) ? sp.date : today;
  const view: View = sp.view === "week" || sp.view === "month" ? sp.view : "day";
  const layout: Layout = sp.layout === "normal" || sp.layout === "vertical" || sp.layout === "horizontal" || sp.layout === "map" ? sp.layout : DEFAULT_LAYOUT[view];
  const teams = await prisma.team.findMany({
    where: { active: true },
    include: { members: { orderBy: { name: "asc" } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const days = view === "day" ? [date] : view === "week" ? weekDays(date) : monthDays(date);
  // The month calendar shows whole weeks (Mon–Sun), so it needs the days around the month too.
  const calDays: string[] = [];
  if (view === "month") for (let d = weekDays(days[0])[0]; d <= weekDays(days[days.length - 1])[6]; d = addDays(d, 1)) calDays.push(d);
  else calDays.push(...days);
  const from = calDays[0];
  const to = addDays(calDays[calDays.length - 1], 1);
  const rows = await prisma.booking.findMany({
    where: { serviceDate: { gte: dayToDate(from), lt: dayToDate(to) }, status: { not: "CANCELLED" } },
    include: { lead: { select: { name: true, phone: true } }, customer: { select: { name: true, phone: true } }, quote: { select: { id: true, service: true } } },
    orderBy: { startMin: "asc" },
  });
  const jobs: Job[] = rows.map((b) => ({
    id: b.id,
    bookingId: b.id,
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
  // Teams with work in the period come first, so nobody has to scroll to find a job.
  const busy = new Set(jobs.map((j) => j.teamId));
  const allTeams = [...withNone.filter((t) => busy.has(t.id)), ...withNone.filter((t) => !busy.has(t.id))];
  const teamOf = new Map(withNone.map((t) => [t.id, t]));

  // Clicking a job opens its summary (JobModal).
  const bookingIds = [...new Set(jobs.map((j) => j.bookingId))];
  const full = new Map((await prisma.booking.findMany({
    where: { id: { in: bookingIds } },
    include: { customer: { select: { name: true, phone: true, email: true, tags: true } }, lead: { select: { name: true, phone: true, email: true } } },
  })).map((b) => [b.id, b]));
  const details: Record<string, JobDetail> = {};
  for (const j of jobs) {
    const b = full.get(j.bookingId);
    if (!b) continue;
    const who = b.customer ?? b.lead;
    const time = `${minutesLabel(j.startMin)} – ${minutesLabel(j.startMin + j.durationMin)}`;
    const date = label(j.day, { month: "long", day: "numeric", year: "numeric" });
    details[j.id] = {
      heading: `${date} / ${time} / ${j.title}`,
      day: label(j.day, { weekday: "long", month: "long", day: "numeric" }),
      customerHref: b.customerId ? `/customers/${b.customerId}` : b.leadId ? `/leads/${b.leadId}` : null,
      name: j.title,
      address: [b.address, b.city, [b.state, b.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
      phone: who?.phone ? formatPhone(who.phone) : null,
      email: who?.email ?? null,
      tags: b.customer?.tags ?? [],
      services: [b.package ?? b.serviceType, b.extraHours ? `+${Number(b.extraHours)} h` : null].filter(Boolean).join(" · ") || null,
      staffNotes: b.notes,
      customerNotes: b.customerNotes,
      frequency: b.frequency,
      date,
      time,
      team: teamOf.get(j.teamId)?.name ?? "Not assigned",
      total: b.amount != null ? `$${Number(b.amount).toFixed(2)}` : null,
      href: `/bookings/${b.id}`,
      repeat: !!j.repeat,
    };
  }

  // Map layout: every job of the period as a pin, coloured by team.
  let points: MapPoint[] = [];
  let noAddress = 0;
  if (layout === "map") {
    const ids = [...new Set(jobs.map((j) => j.bookingId))];
    await geocodeBookings(ids);
    const geo = new Map((await prisma.booking.findMany({ where: { id: { in: ids } }, select: { id: true, lat: true, lng: true } })).map((g) => [g.id, g]));
    for (const j of jobs) {
      const g = geo.get(j.bookingId);
      if (g?.lat == null || g.lng == null) { noAddress++; continue; }
      const t = teamOf.get(j.teamId);
      points.push({ id: j.id, lat: g.lat, lng: g.lng, color: t?.color ?? "#98a2b3", title: j.title, team: t?.name ?? "Not assigned", time: minutesLabel(j.startMin), day: label(j.day, { weekday: "short", month: "short", day: "numeric" }), service: j.service, href: j.href });
    }
  }

  const href = (d: string, v: View = view, l: Layout | null = sp.layout ? layout : null) =>
    `/scheduler?view=${v}&date=${d}${l ? `&layout=${l}` : ""}`;
  const move = (n: number) => (view === "day" ? addDays(date, n) : view === "week" ? addDays(date, 7 * n) : addMonths(date, n));
  const title =
    view === "day"
      ? label(date, { weekday: "long", month: "short", day: "numeric", year: "numeric" })
      : view === "week"
        ? `${label(days[0], { month: "short", day: "numeric" })} – ${label(days[6], { month: "short", day: "numeric", year: "numeric" })}`
        : label(date, { month: "long", year: "numeric" });
  const hrefDay = (d: string) => href(d, "day");
  const props = { teams: allTeams, jobs, days, today, hrefDay, teamOf };

  return (
    <>
      <h1>Scheduler</h1>
      <div className="sched-bar">
        <strong style={{ fontSize: 19 }}>{title}</strong>
        <div className="seg">
          {(["day", "month", "week"] as View[]).map((v) => (
            <a key={v} href={href(date, v)} className={view === v ? "active" : ""}>{v[0].toUpperCase() + v.slice(1)}</a>
          ))}
        </div>
        <div className="seg">
          {(["normal", "vertical", "horizontal", "map"] as Layout[]).map((l) => (
            <a key={l} href={href(date, view, l)} className={layout === l ? "active" : ""}>{l[0].toUpperCase() + l.slice(1)}</a>
          ))}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
          <a href={href(today)} className={`seg-btn${days.includes(today) ? " muted" : ""}`}>Today</a>
          <div className="seg">
            <a href={href(move(-1))} aria-label="Previous">‹</a>
            <a href={href(move(1))} aria-label="Next">›</a>
          </div>
          <DateJump key={date} date={date} view={view} layout={sp.layout ? layout : undefined} />
        </div>
      </div>

      <JobModal details={details} />
      {allTeams.length === 0 ? (
        <div className="card">
          No teams yet. <a href="/teams">Add your cleaning teams</a> and they will show up here.
        </div>
      ) : (
        <div className="sched-wrap">
          {layout === "map" && (
            <>
              <div className="map-legend">
                {allTeams.filter((t) => busy.has(t.id)).map((t) => (
                  <span key={t.id}><i style={{ background: t.color }} />{t.name} ({jobs.filter((j) => j.teamId === t.id).length})</span>
                ))}
              </div>
              <BookingMap points={points} />
              <p className="muted-s">{points.length} of {jobs.length} jobs on the map.{noAddress ? ` ${noAddress} have no address that could be found.` : ""}</p>
            </>
          )}
          {view === "day" && layout === "vertical" && <DayGrid teams={allTeams} jobs={jobs} />}
          {view === "day" && layout === "horizontal" && <DayRows {...props} />}
          {view === "day" && layout === "normal" && <DayNormal {...props} />}
          {view !== "day" && layout === "horizontal" && <WeekGrid {...props} />}
          {view !== "day" && layout === "vertical" && <DaysByTeam {...props} />}
          {view === "week" && layout === "normal" && <CalendarGrid {...props} weeks={[days]} />}
          {view === "month" && layout === "normal" && (
            <CalendarGrid {...props} month={date.slice(0, 7)} weeks={Array.from({ length: calDays.length / 7 }, (_, i) => calDays.slice(i * 7, i * 7 + 7))} />
          )}
        </div>
      )}
    </>
  );
}

type TeamRow = { id: string; name: string; color: string; members: { name: string }[] };
type Job = { id: string; bookingId: string; day: string; teamId: string; startMin: number; durationMin: number; title: string; service: string | null; href: string | null; repeat?: boolean };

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
        bookingId: b.id,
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
/** Every team's working hours (green "Available time", like Launch27): 7 AM – 7 PM. */
const AVAIL_FROM = 7 * 60, AVAIL_TO = 19 * 60;
const ROW = 28; // px, must match .sched td height
const FIRST = 6 * 60;

function JobBlock({ j, color }: { j: Job; color: string }) {
  const height = Math.max(1, j.durationMin / 30) * ROW - 3;
  const time = `${minutesLabel(j.startMin)} – ${minutesLabel(j.startMin + j.durationMin)}`;
  return (
    <a href={j.href ?? "#"} data-job={j.id} className={`sched-job${j.repeat ? " repeat" : ""}`} style={{ height, background: `linear-gradient(${color}26, ${color}26), #fff`, borderLeft: `3px solid ${color}` }} title={`${j.title} · ${time}${j.repeat ? " · recurring" : ""}`}>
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
              <td key={t.id} className={`slot${t.id !== NO_TEAM && FIRST + i * 30 >= AVAIL_FROM && FIRST + i * 30 < AVAIL_TO ? " avail" : ""}`}>
                {at(t.id, i).map((j) => <JobBlock key={j.id} j={j} color={t.color} />)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const shortTime = (m: number) => minutesLabel(m).replace(":00", "").replace(" AM", "a").replace(" PM", "p");
const dayHead = (d: string, today: string, many: boolean) => (
  <>{many ? <>{label(d, { weekday: "narrow" })}<br />{Number(d.slice(8))}</> : label(d, { weekday: "short", month: "numeric", day: "numeric" })}</>
);

function Chip({ j, t, compact, showTeam }: { j: Job; t?: TeamRow; compact?: boolean; showTeam?: boolean }) {
  const color = t?.color ?? "#98a2b3";
  const time = `${minutesLabel(j.startMin)} – ${minutesLabel(j.startMin + j.durationMin)}`;
  return (
    <a href={j.href ?? "#"} data-job={j.id} className={`sched-chip${j.repeat ? " repeat" : ""}`} style={{ background: `${color}26`, borderLeft: `3px solid ${color}` }}
      title={`${j.title} · ${time}${t ? ` · ${t.name}` : ""}${j.repeat ? " · recurring" : ""}`}>
      {compact ? `${shortTime(j.startMin)} ${j.title.split(/\s+/)[0]}` : <>{minutesLabel(j.startMin)} {j.repeat ? "↻ " : ""}{j.title}{showTeam && t ? <span className="muted-s"> · {t.name}</span> : null}</>}
    </a>
  );
}

/** Horizontal: teams down the side, days (week or month) across. */
function WeekGrid({ teams, jobs, days, today, hrefDay }: GridProps) {
  const many = days.length > 7;
  return (
    <table className="sched" style={many ? { width: 200 + days.length * 92 } : undefined}>
      <thead>
        <tr>
          <th style={{ width: 200 }} className="time-head">Team</th>
          {days.map((d) => (
            <th key={d} style={{ textAlign: "center", ...(d === today ? { color: "var(--brand-dark)", background: "var(--brand-soft)" } : {}) }}>
              <a href={hrefDay(d)} style={{ color: "inherit" }}>{dayHead(d, today, many)}</a>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {teams.map((t) => (
          <tr key={t.id}>
            <td className="time" style={{ borderLeft: `3px solid ${t.color}`, width: 200 }}>
              <TeamHead t={t} />
            </td>
            {days.map((d) => (
              <td key={d} className="slot" style={{ height: many ? 60 : 90, verticalAlign: "top", background: d === today ? "#f6fcf8" : undefined, padding: many ? "0 3px" : undefined }}>
                {jobs.filter((j) => j.teamId === t.id && j.day === d).map((j) => <Chip key={j.id} j={j} t={t} compact={many} />)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Vertical for week / month: days down the side, teams across. */
function DaysByTeam({ teams, jobs, days, today, hrefDay }: GridProps) {
  return (
    <table className="sched" style={{ width: teams.length * 130 + 110 > 1000 ? teams.length * 130 + 110 : "100%" }}>
      <thead>
        <tr>
          <th style={{ width: 110 }} className="time-head" />
          {teams.map((t) => (
            <th key={t.id} style={{ borderTop: `3px solid ${t.color}`, width: 130 }}><TeamHead t={t} /></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {days.map((d) => (
          <tr key={d} className="hour">
            <td className="time" style={{ width: 110, ...(d === today ? { color: "var(--brand-dark)", fontWeight: 700 } : {}) }}>
              <a href={hrefDay(d)} style={{ color: "inherit" }}>{label(d, { weekday: "short", month: "short", day: "numeric" })}</a>
            </td>
            {teams.map((t) => (
              <td key={t.id} className="slot" style={{ verticalAlign: "top", height: 44, background: d === today ? "#f6fcf8" : undefined }}>
                {jobs.filter((j) => j.teamId === t.id && j.day === d).map((j) => <Chip key={j.id} j={j} t={t} compact />)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Normal for week / month: a plain calendar, every team's jobs together (team color on each). */
function CalendarGrid({ jobs, today, hrefDay, teamOf, weeks, month }: GridProps & { weeks: string[][]; month?: string }) {
  return (
    <table className="sched cal">
      <thead>
        <tr>{weeks[0].map((d) => <th key={d} style={{ textAlign: "center" }}>{label(d, { weekday: "short" })}</th>)}</tr>
      </thead>
      <tbody>
        {weeks.map((w) => (
          <tr key={w[0]}>
            {w.map((d) => {
              const mine = jobs.filter((j) => j.day === d);
              const out = month && d.slice(0, 7) !== month;
              return (
                <td key={d} className="slot" style={{ verticalAlign: "top", height: month ? 120 : 420, background: d === today ? "#f6fcf8" : out ? "#fafafa" : undefined, opacity: out ? 0.55 : 1 }}>
                  <a href={hrefDay(d)} className="cal-day" style={d === today ? { color: "var(--brand-dark)", fontWeight: 700 } : undefined}>
                    {month ? Number(d.slice(8)) : label(d, { month: "short", day: "numeric" })}
                  </a>
                  {mine.map((j) => <Chip key={j.id} j={j} t={teamOf.get(j.teamId)} showTeam={!month} compact={!!month} />)}
                  {month && mine.length > 0 && <div className="muted-s" style={{ fontSize: 11 }}>{mine.length} job{mine.length > 1 ? "s" : ""}</div>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const HOUR_PX = 110; // horizontal day view: width of one hour
const H_FIRST = 6, H_LAST = 21;

/** Horizontal day: teams down the side, hours across (like Launch27's Horizontal). */
function DayRows({ teams, jobs }: GridProps) {
  const hours = Array.from({ length: H_LAST - H_FIRST }, (_, i) => H_FIRST + i);
  const width = hours.length * HOUR_PX;
  const x = (min: number) => Math.max(0, ((min - H_FIRST * 60) / 60) * HOUR_PX);
  return (
    <div className="hday" style={{ width: 200 + width }}>
      <div className="hday-row hday-head">
        <div className="hday-team">Teams</div>
        <div className="hday-track" style={{ width }}>
          {hours.map((h) => <div key={h} className="hday-hour" style={{ left: x(h * 60), width: HOUR_PX }}>{((h + 11) % 12) + 1}{h < 12 ? "am" : "pm"}</div>)}
        </div>
      </div>
      {teams.map((t) => {
        const mine = jobs.filter((j) => j.teamId === t.id);
        // Overlapping jobs go on separate lines inside the row.
        const lanes: number[] = [];
        const placed = mine.map((j) => {
          let lane = lanes.findIndex((end) => end <= j.startMin);
          if (lane < 0) lane = lanes.length;
          lanes[lane] = j.startMin + j.durationMin;
          return { j, lane };
        });
        const laneCount = Math.max(1, lanes.length);
        return (
          <div key={t.id} className="hday-row" style={{ height: 14 + laneCount * 44 }}>
            <div className="hday-team" style={{ borderLeft: `3px solid ${t.color}` }}><TeamHead t={t} /></div>
            <div className="hday-track" style={{ width }}>
              {t.id !== NO_TEAM && (
                <div className="hday-avail" style={{ left: x(AVAIL_FROM), width: x(AVAIL_TO) - x(AVAIL_FROM) }}>
                  {mine.some((j) => j.startMin < AVAIL_FROM + 120) ? null : <span>Available time</span>}
                </div>
              )}
              {hours.map((h) => <div key={h} className="hday-line" style={{ left: x(h * 60) }} />)}
              {placed.map(({ j, lane }) => (
                <a key={j.id} href={j.href ?? "#"} data-job={j.id} className={`sched-job hday-job${j.repeat ? " repeat" : ""}`}
                  style={{ left: x(j.startMin) + 2, width: Math.max(40, (j.durationMin / 60) * HOUR_PX - 4), top: 7 + lane * 44, height: 40, background: `linear-gradient(${t.color}26, ${t.color}26), #fff`, borderLeft: `3px solid ${t.color}` }}
                  title={`${j.title} · ${minutesLabel(j.startMin)} – ${minutesLabel(j.startMin + j.durationMin)}`}>
                  <strong>{j.repeat ? "↻ " : ""}{j.title}</strong>
                  {minutesLabel(j.startMin)} – {minutesLabel(j.startMin + j.durationMin)}{j.service ? ` · ${j.service}` : ""}
                </a>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Normal day: one calendar column with every team's jobs (side by side when they overlap). */
function DayNormal({ jobs, teamOf }: GridProps) {
  const slots = timeSlots(6, 21);
  const lanes: number[] = [];
  const placed = jobs.map((j) => {
    let lane = lanes.findIndex((end) => end <= j.startMin);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = j.startMin + j.durationMin;
    return { j, lane };
  });
  const n = Math.max(1, lanes.length);
  const laneW = Math.max(150, Math.floor(900 / n));
  return (
    <div className="dnorm" style={{ height: slots.length * ROW, minWidth: 90 + n * laneW }}>
      {slots.map((s, i) => (
        <div key={s} className={`dnorm-line${i % 2 ? " half" : ""}`} style={{ top: i * ROW }}><span>{i % 2 ? "" : s}</span></div>
      ))}
      {placed.map(({ j, lane }) => {
        const t = teamOf.get(j.teamId);
        const color = t?.color ?? "#98a2b3";
        return (
          <a key={j.id} href={j.href ?? "#"} data-job={j.id} className={`sched-job${j.repeat ? " repeat" : ""}`}
            style={{ left: 90 + lane * laneW, width: laneW - 6, right: "auto", top: ((Math.max(j.startMin, FIRST) - FIRST) / 30) * ROW + 1, height: Math.max(1, j.durationMin / 30) * ROW - 3, background: `${color}26`, borderLeft: `3px solid ${color}` }}
            title={`${j.title} · ${t?.name ?? ""}`}>
            <strong>{j.repeat ? "↻ " : ""}{j.title}</strong>
            {minutesLabel(j.startMin)} – {minutesLabel(j.startMin + j.durationMin)}
            <div>{t?.name ?? "Not assigned"}{j.service ? ` · ${j.service}` : ""}</div>
          </a>
        );
      })}
    </div>
  );
}
