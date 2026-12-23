import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { CustomerForm } from "@/components/CustomerForm";
import { addCustomerTag, removeCustomerTag, saveCustomerNotes } from "@/lib/customers";
import { addDays, dateToDay, dayToDate, minutesLabel, todayEastern } from "@/lib/calendar";
import { forecastDates, frequencyWeeks } from "@/lib/recurring";
import { formatPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

type Tab = "completed" | "upcoming" | "cancelled" | "feedback" | "quotes";
const TABS: Tab[] = ["completed", "upcoming", "cancelled", "feedback", "quotes"];
const TAB_LABEL: Record<Tab, string> = { completed: "Completed Bookings", upcoming: "Upcoming Bookings", cancelled: "Cancelled Bookings", feedback: "Feedback", quotes: "Quotes Sent" };
const FORECAST_WEEKS = 26; // like Launch27, show about half a year of upcoming recurring visits

type Item = {
  key: string; href: string; day: string | null; startMin: number | null; durationMin: number | null;
  frequency: string | null; serviceType: string | null; pkg: string | null; amount: unknown;
  address: string | null; city: string | null; state: string | null; zip: string | null;
  team: { name: string; color: string } | null; cancelled: boolean; rating: number | null; ratingComment: string | null; forecast: boolean;
};
type BookingRow = {
  id: string; serviceDate: Date | null; startMin: number | null; durationMin: number | null; frequency: string | null; serviceType: string | null;
  package: string | null; amount: unknown; address: string | null; city: string | null; state: string | null; zip: string | null;
  status: string; rating: number | null; ratingComment: string | null; team: { name: string; color: string } | null;
};
const toItem = (b: BookingRow, day?: string): Item => ({
  key: day ? `${b.id}:${day}` : b.id, href: `/bookings/${b.id}`, day: day ?? (b.serviceDate ? dateToDay(b.serviceDate) : null),
  startMin: b.startMin, durationMin: b.durationMin, frequency: b.frequency, serviceType: b.serviceType, pkg: b.package, amount: b.amount,
  address: b.address, city: b.city, state: b.state, zip: b.zip, team: b.team, cancelled: b.status === "CANCELLED",
  rating: day ? null : b.rating, ratingComment: day ? null : b.ratingComment, forecast: !!day,
});
const AVATAR = ["#c3c93a", "#3aa1c9", "#c97a3a", "#7a3ac9", "#3ac98a", "#c93a6a"];

const money = (v: unknown) => (v == null ? "–" : `$${Number(v).toFixed(2)}`);
const initials = (name: string | null | undefined) =>
  (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
const mdyDay = (day: string) => {
  const [y, m, d] = day.split("-");
  return `${m}/${d}/${y}`;
};
const hm = (min: number) => minutesLabel(min).replace(" ", "");

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; edit?: string; msg?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) notFound();
  const today = dayToDate(todayEastern());
  const mine = { OR: [{ customerId: c.id }, ...(c.leadId ? [{ leadId: c.leadId }] : [])] };
  const include = { team: { select: { name: true, color: true } } };
  const [upcoming, completed, cancelled, quotes] = await Promise.all([
    prisma.booking.findMany({ where: { AND: [mine, { status: "ACTIVE" }, { OR: [{ serviceDate: { gte: today } }, { serviceDate: null }] }] }, orderBy: [{ serviceDate: "asc" }, { startMin: "asc" }], include }),
    prisma.booking.findMany({ where: { AND: [mine, { OR: [{ status: "COMPLETED" }, { status: "ACTIVE", serviceDate: { lt: today } }] }] }, orderBy: { serviceDate: "desc" }, include }),
    prisma.booking.findMany({ where: { AND: [mine, { status: "CANCELLED" }] }, orderBy: { serviceDate: "desc" }, include }),
    c.leadId
      ? prisma.quote.findMany({ where: { leadId: c.leadId }, orderBy: { createdAt: "desc" }, include: { agent: true, messages: { select: { channel: true, status: true } }, booking: { select: { id: true, status: true } } } })
      : Promise.resolve([]),
  ]);
  // Weekly / biweekly / … bookings repeat until the service is cancelled (or a later booking takes over).
  const todayDay = todayEastern();
  const real = [...upcoming, ...completed];
  const repeatUpcoming: Item[] = [];
  const repeatDone: Item[] = [];
  for (const b of real) {
    const weeks = frequencyWeeks(b.frequency);
    if (!weeks || !b.serviceDate) continue;
    const start = dateToDay(b.serviceDate);
    const next = real.map((o) => (o.id !== b.id && o.serviceDate ? dateToDay(o.serviceDate) : "")).filter((d) => d > start).sort()[0];
    for (const d of forecastDates(start, weeks, start, addDays(todayDay, FORECAST_WEEKS * 7), next)) {
      (d < todayDay ? repeatDone : repeatUpcoming).push(toItem(b, d));
    }
  }
  const byDay = (a: Item, b: Item) => (a.day ?? "9999").localeCompare(b.day ?? "9999") || (a.startMin ?? 0) - (b.startMin ?? 0);
  const upcomingItems = [...upcoming.map((b) => toItem(b)), ...repeatUpcoming].sort(byDay);
  const completedItems = [...completed.map((b) => toItem(b)), ...repeatDone].sort(byDay).reverse();
  const cancelledItems = cancelled.map((b) => toItem(b));
  const feedbackItems = [...completed, ...upcoming, ...cancelled].filter((b) => b.rating != null).map((b) => toItem(b)).sort(byDay).reverse();
  const counts: Record<Tab, number> = { completed: completedItems.length, upcoming: upcomingItems.length, cancelled: cancelledItems.length, feedback: feedbackItems.length, quotes: quotes.length };
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : upcomingItems.length || !quotes.length ? "upcoming" : "quotes";
  const list = tab === "upcoming" ? upcomingItems : tab === "completed" ? completedItems : tab === "cancelled" ? cancelledItems : tab === "feedback" ? feedbackItems : [];
  const all = [...upcoming, ...completed, ...cancelled];
  const fmtAddr = (x: { address: string | null; city: string | null; state: string | null; zip: string | null }) =>
    [x.address, x.city, [x.state, x.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const addresses = [...new Set([fmtAddr(c), ...all.map(fmtAddr)].filter(Boolean))];
  const payment = all.find((b) => b.paymentMethod)?.paymentMethod;
  const color = AVATAR[(c.name ?? c.id).length % AVATAR.length];

  return (
    <>
      <h1 style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <a href="/customers" style={{ color: "inherit" }}>Customers</a>
        <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: 20 }}>/ {c.name ?? "Customer"}</span>
      </h1>
      {sp.msg && <p style={{ color: "var(--danger)" }}>⚠️ {sp.msg}</p>}

      <div className="cust">
        <aside className="cust-side card">
          <div className="cust-legend">
            Customer Info
            <details className="gear">
              <summary title="Actions">⚙︎ ▾</summary>
              <div className="gear-menu">
                <a href={`/customers/${c.id}?edit=1`}>Edit Contact Info</a>
                {c.leadId && <a href={`/quotes/new?lead=${c.leadId}`}>Send a Quote</a>}
                <a href={`/bookings/new?customer=${c.id}`}>Create Booking</a>
                <a href={`/customers/${c.id}/texts`}>Send a Text</a>
                <a href={`/customers/${c.id}/emails`}>Send an Email</a>
              </div>
            </details>
          </div>
          <div className="cust-avatar" style={{ background: color }}>{initials(c.name)}</div>
          <div style={{ textAlign: "center", lineHeight: 1.6 }}>
            <strong>{c.name ?? "–"}</strong>
            <div>{c.phone?.startsWith("+1") ? formatPhone(c.phone) : c.phone ?? ""}</div>
            <div style={{ wordBreak: "break-all" }}>{c.email ?? ""}</div>
            <div className="cust-contact">
              <a href={`/customers/${c.id}/texts`} className="bk-btn">💬 Text</a>
              <a href={`/customers/${c.id}/emails`} className="bk-btn">✉️ Email</a>
            </div>
            <div style={{ color: "var(--muted)", marginTop: 10 }}>Customer since {c.createdAt.getFullYear()}</div>
            {!c.active && <span className="badge LOST">Inactive</span>}
          </div>
          {sp.edit === "1" && <CustomerForm c={c} />}

          <div className="cust-legend">Addresses</div>
          {addresses.length === 0 ? <p className="muted-s">No address yet.</p> : (
            <>
              <div style={{ fontWeight: 600, fontSize: 14 }}>Default Address:</div>
              <p style={{ marginTop: 4 }}>{addresses[0]}</p>
              {addresses.slice(1).map((a) => <p key={a} className="muted-s">{a}</p>)}
            </>
          )}

          <div className="cust-legend">Tags</div>
          <div className="tags">
            {c.tags.map((t) => (
              <form key={t} action={removeCustomerTag} className="tag">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="tag" value={t} />
                {t} <button title="Remove tag">×</button>
              </form>
            ))}
          </div>
          <form action={addCustomerTag} style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <input type="hidden" name="id" value={c.id} />
            <input name="tag" placeholder="Add a tag (door code, pets…)" style={{ flex: 1, minWidth: 0 }} />
            <button>Add</button>
          </form>

          <div className="cust-legend">Notes</div>
          <form action={saveCustomerNotes}>
            <input type="hidden" name="id" value={c.id} />
            <textarea name="notes" rows={3} defaultValue={c.notes ?? ""} style={{ width: "100%", boxSizing: "border-box" }} />
            <button style={{ marginTop: 6 }}>Save notes</button>
          </form>

          <div className="cust-legend">Payment Method</div>
          <p className="muted-s">{payment ?? "None yet"}</p>
        </aside>

        <section className="cust-main card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
            <details className="tab-pick">
              <summary>{TAB_LABEL[tab]} ({counts[tab]}) <span style={{ fontSize: 14 }}>▾</span></summary>
              <div className="gear-menu" style={{ left: 0, right: "auto", minWidth: 260 }}>
                {TABS.map((t) => (
                  <a key={t} href={`/customers/${c.id}?tab=${t}`}>{t === tab ? "✓ " : ""}{TAB_LABEL[t]} ({counts[t]})</a>
                ))}
              </div>
            </details>
            <a href={`/bookings/new?customer=${c.id}`} className="bk-btn" style={{ padding: "10px 18px" }}>Create Booking</a>
          </div>

          {tab === "quotes" ? (
            quotes.length === 0 ? <p className="muted-s">Customer has 0 Quotes.</p> : quotes.map((q) => (
              <div key={q.id} className="cust-item">
                <a href={`/quotes/${q.id}`} className="cust-item-title">{q.service} · {money(q.price)}</a>
                <div>Sent {q.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" })}{q.agent ? ` by ${q.agent.name}` : ""}</div>
                <div className="muted-s">📅 {q.frequency} · {q.messages.map((m) => `${m.channel === "sms" ? "Text" : "Email"} ${m.status === "sent" ? "sent" : m.status === "test" ? "test" : m.status}`).join(" · ") || "not sent"}</div>
                <div style={{ marginTop: 8, display: "flex", gap: 10, alignItems: "center" }}>
                  {q.acceptedAt ? <span className="badge BOOKED">Approved by customer</span> : q.viewedAt ? <span className="badge QUOTED">Opened</span> : <span className="badge NEW">Not opened</span>}
                  {q.booking && q.booking.status !== "CANCELLED"
                    ? <a href={`/bookings/${q.booking.id}`}>📅 Booked</a>
                    : <a href={`/bookings/new?quote=${q.id}`} className="convert-btn">Convert to booking</a>}
                </div>
              </div>
            ))
          ) : list.length === 0 ? (
            <p className="muted-s">Customer has 0 {TAB_LABEL[tab]}.</p>
          ) : (
            list.map((b) => (
              <div key={b.key} className="cust-item cust-booking">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <a href={b.href} className="cust-item-title">{fmtAddr(b) || addresses[0] || "No address"}</a>
                  <div>
                    {b.day ? mdyDay(b.day) : "No date"}
                    {b.startMin != null && ` ${hm(b.startMin)}${b.durationMin ? ` - ${hm(b.startMin + b.durationMin)}` : ""}`}
                    {b.forecast && <span className="badge NEW" style={{ marginLeft: 8 }}>↻ Recurring</span>}
                    {b.cancelled && <span className="badge LOST" style={{ marginLeft: 8 }}>Cancelled</span>}
                  </div>
                  <div className="muted-s">📅 {b.frequency ?? "One Time"}</div>
                  <div style={{ fontWeight: 600 }}>{b.serviceType ?? "Service"}</div>
                  {b.pkg && <div className="muted-s">{b.pkg}</div>}
                  <div style={{ fontWeight: 600, marginTop: 4 }}>{money(b.amount)}</div>
                </div>
                <div className="cust-team">
                  {b.team ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="team-avatar" style={{ background: b.team.color }}>{initials(b.team.name)}</span>
                      <span style={{ fontSize: 17 }}>{b.team.name}</span>
                    </div>
                  ) : <span className="muted-s">No team assigned</span>}
                  <div className="stars" title={b.rating ? `${b.rating} of 5` : "Not rated"}>
                    {[1, 2, 3, 4, 5].map((n) => <span key={n}>{b.rating != null && n <= b.rating ? "★" : "☆"}</span>)}
                  </div>
                  <div className="muted-s">{b.ratingComment || "---"}</div>
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </>
  );
}
