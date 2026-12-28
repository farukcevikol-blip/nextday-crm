import { prisma } from "@/lib/db";
import { currentUser } from "@/lib/currentUser";
import { FILTERS, bookingWhere } from "@/lib/bookingList";
import { dateToDay, minutesLabel } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";
import { BookingFilter } from "@/components/BookingFilter";

export const dynamic = "force-dynamic";

const PER = 25;
const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
function when(d: Date | null, start: number | null, dur: number | null) {
  if (!d) return { day: "No date", rest: "" };
  const x = new Date(`${dateToDay(d)}T12:00:00Z`);
  const day = `${x.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })} ${ord(x.getUTCDate())}`;
  const wd = x.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const t = start == null ? "" : `${minutesLabel(start).replace(" ", "")}${dur ? ` - ${minutesLabel(start + dur).replace(" ", "")}` : ""}`;
  return { day, rest: [t, wd].filter(Boolean).join(" / ") };
}

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ view?: string; filter?: string; page?: string }> }) {
  const isAgent = (await currentUser())?.role === "AGENT";
  const sp = await searchParams;
  const view = sp.view === "cancelled" ? "cancelled" : "active";
  const filter = FILTERS.some((f) => f.value === sp.filter) ? sp.filter! : "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const where = bookingWhere(view, filter);
  const [total, rows] = await Promise.all([
    prisma.booking.count({ where }),
    prisma.booking.findMany({
      where,
      orderBy: view === "cancelled" ? [{ updatedAt: "desc" }] : [{ serviceDate: "asc" }, { startMin: "asc" }],
      skip: (page - 1) * PER,
      take: PER,
      include: { lead: true, customer: true, team: true },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PER));
  const link = (p: number) =>
    `/bookings?${new URLSearchParams({ ...(view === "cancelled" ? { view } : {}), ...(filter !== "all" ? { filter } : {}), page: String(p) })}`;

  return (
    <>
      <h1 style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span className="count-pill">{total}</span> {view === "cancelled" ? "Cancelled Bookings" : "Active Bookings"}
      </h1>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
        {view === "active" && <BookingFilter value={filter} />}
        {!isAgent && <a href={`/bookings/export?${new URLSearchParams({ view, filter })}`} className="bk-btn back" style={{ padding: "9px 16px", fontSize: 14 }}>Download CSV</a>}
        {!isAgent && <a href="/bookings/import" className="bk-btn back" style={{ padding: "9px 16px", fontSize: 14 }}>Import from Launch27</a>}
        <a href="/bookings/new" className="bk-btn" style={{ padding: "9px 16px", fontSize: 14, background: "var(--brand)" }}>＋ New Booking</a>
        <div className="pills" style={{ margin: "0 0 0 auto" }}>
          <a href={link(1)}>«</a>
          <a href={link(Math.max(1, page - 1))}>‹</a>
          <span style={{ padding: "0 8px", fontSize: 14 }}>Page {page} of {pages}</span>
          <a href={link(Math.min(pages, page + 1))}>›</a>
          <a href={link(pages)}>»</a>
        </div>
      </div>
      <table className="bookings-list">
        <thead>
          <tr><th>Date / Time</th><th>Customer</th><th>Service location</th><th>Service</th><th>Team</th><th>Total</th></tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const who = b.customer ?? b.lead;
            const w = when(b.serviceDate, b.startMin, b.durationMin);
            const addr = [b.address, b.city, [b.state, b.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || b.customer?.address || "–";
            return (
              <tr key={b.id}>
                <td style={{ whiteSpace: "nowrap" }}>
                  <a href={`/bookings/${b.id}`} style={{ color: "inherit" }}><strong>{w.day}</strong>{w.rest && ` / ${w.rest}`}</a>
                </td>
                <td>
                  {b.customerId ? <a href={`/customers/${b.customerId}`}>{who?.name ?? "–"}</a> : who?.name ?? "–"}
                  {who?.phone && <div className="muted-s">{formatPhone(who.phone)}</div>}
                  {b.customer?.tags.length ? (
                    <div className="tags" style={{ marginTop: 6 }}>{b.customer.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
                  ) : null}
                </td>
                <td>{addr}</td>
                <td>{b.package ?? b.serviceType ?? "–"}<div className="muted-s">{b.frequency ?? ""}</div></td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {b.team ? (
                    <><span className="team-dot" style={{ background: b.team.color }}>{b.team.name[0]}</span>{b.team.name}</>
                  ) : <span className="muted-s">Unassigned</span>}
                </td>
                <td style={{ fontWeight: 600 }}>{b.amount != null ? `$${Number(b.amount).toFixed(2)}` : "–"}</td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={6}>No {view} bookings.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
