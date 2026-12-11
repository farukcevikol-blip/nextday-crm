import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { CustomerForm } from "@/components/CustomerForm";
import { dateToDay, label, minutesLabel, todayEastern, dayToDate } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const money = (v: unknown) => (v == null ? "–" : `$${Number(v).toFixed(2).replace(/\.00$/, "")}`);
const when = (d: Date | null, start: number | null) =>
  d ? `${label(dateToDay(d), { weekday: "short", month: "short", day: "numeric", year: "numeric" })}${start != null ? ` · ${minutesLabel(start)}` : ""}` : "–";

type B = {
  id: string;
  serviceDate: Date | null;
  startMin: number | null;
  serviceType: string | null;
  package: string | null;
  frequency: string | null;
  amount: unknown;
  status: string;
  team: { name: string; color: string } | null;
};

function BookingTable({ rows, empty }: { rows: B[]; empty: string }) {
  if (rows.length === 0) return <p style={{ color: "var(--muted)" }}>{empty}</p>;
  return (
    <table>
      <thead><tr><th>Date</th><th>Service</th><th>Frequency</th><th>Team</th><th>Total</th><th>Status</th></tr></thead>
      <tbody>
        {rows.map((b) => (
          <tr key={b.id}>
            <td style={{ whiteSpace: "nowrap" }}><a href={`/bookings/${b.id}`}>{when(b.serviceDate, b.startMin)}</a></td>
            <td>{b.package ?? b.serviceType ?? "–"}</td>
            <td>{b.frequency ?? "–"}</td>
            <td>{b.team ? <><span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 3, background: b.team.color, marginRight: 6 }} />{b.team.name}</> : "–"}</td>
            <td>{money(b.amount)}</td>
            <td><span className={`badge ${b.status === "CANCELLED" ? "LOST" : b.status === "COMPLETED" ? "BOOKED" : "QUOTED"}`}>{b.status.toLowerCase()}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; edit?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) notFound();
  const today = dayToDate(todayEastern());
  const bookingWhere = { OR: [{ customerId: c.id }, ...(c.leadId ? [{ leadId: c.leadId }] : [])] };
  const include = { team: { select: { name: true, color: true } } };
  const [quotes, future, past, cancelled] = await Promise.all([
    c.leadId
      ? prisma.quote.findMany({ where: { leadId: c.leadId }, orderBy: { createdAt: "desc" }, include: { agent: true, messages: { select: { channel: true, status: true } }, booking: { select: { id: true, status: true } } } })
      : Promise.resolve([]),
    prisma.booking.findMany({ where: { AND: [bookingWhere, { status: "ACTIVE" }, { OR: [{ serviceDate: { gte: today } }, { serviceDate: null }] }] }, orderBy: [{ serviceDate: "asc" }, { startMin: "asc" }], include }),
    prisma.booking.findMany({ where: { AND: [bookingWhere, { status: { not: "CANCELLED" } }, { OR: [{ serviceDate: { lt: today } }, { status: "COMPLETED" }] }] }, orderBy: { serviceDate: "desc" }, include }),
    prisma.booking.findMany({ where: { AND: [bookingWhere, { status: "CANCELLED" }] }, orderBy: { serviceDate: "desc" }, include }),
  ]);
  const address = [c.address, c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const sent = (ms: { channel: string; status: string }[]) =>
    ms.length === 0 ? "–" : ms.map((m) => `${m.channel === "sms" ? "Text" : "Email"} ${m.status === "sent" ? "✅" : m.status === "test" ? "🧪" : "⚠️"}`).join(" · ");

  return (
    <>
      <h1 style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        {c.name ?? "Customer"}
        {!c.active && <span className="badge LOST">Inactive</span>}
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {c.leadId && <a href={`/quotes/new?lead=${c.leadId}`} className="bk-btn back" style={{ padding: "8px 14px", fontSize: 14 }}>＋ New Quote</a>}
          <a href={`/bookings/new?customer=${c.id}`} className="bk-btn" style={{ padding: "8px 14px", fontSize: 14, background: "var(--brand)" }}>＋ New Booking</a>
        </span>
      </h1>
      {sp.msg && <p style={{ color: "#b42318" }}>⚠️ {sp.msg}</p>}

      <div className="stats" style={{ marginBottom: 16 }}>
        <div className="stat"><div className="label">Phone</div><div className="value" style={{ fontSize: 17 }}>{c.phone?.startsWith("+1") ? formatPhone(c.phone) : c.phone ?? "–"}</div></div>
        <div className="stat"><div className="label">Email</div><div className="value" style={{ fontSize: 17, wordBreak: "break-all" }}>{c.email ?? "–"}</div></div>
        <div className="stat"><div className="label">Address</div><div className="value" style={{ fontSize: 15 }}>{address || "–"}</div></div>
        <div className="stat"><div className="label">Bookings</div><div className="value">{future.length + past.length}</div></div>
      </div>

      <h3>Quotes sent</h3>
      {quotes.length === 0 ? <p style={{ color: "var(--muted)" }}>No quotes yet.</p> : (
        <table>
          <thead><tr><th>Sent</th><th>Service</th><th>Price</th><th>Agent</th><th>Sent by</th><th>Customer</th><th>Booking</th></tr></thead>
          <tbody>
            {quotes.map((q) => (
              <tr key={q.id}>
                <td style={{ whiteSpace: "nowrap" }}><a href={`/quotes/${q.id}`}>{q.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}</a></td>
                <td>{q.service}<div style={{ fontSize: 12, color: "var(--muted)" }}>{q.frequency}</div></td>
                <td>{money(q.price)}</td>
                <td>{q.agent?.name ?? "–"}</td>
                <td style={{ fontSize: 13 }}>{sent(q.messages)}</td>
                <td>{q.acceptedAt ? "✅ approved" : q.viewedAt ? "👀 opened" : "–"}</td>
                <td>
                  {q.booking && q.booking.status !== "CANCELLED"
                    ? <a href={`/bookings/${q.booking.id}`}>📅 booked</a>
                    : <a href={`/bookings/new?quote=${q.id}`} className="convert-btn">Convert to booking</a>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>Future bookings</h3>
      <BookingTable rows={future} empty="No upcoming bookings." />
      <h3>Past bookings</h3>
      <BookingTable rows={past} empty="No past bookings." />
      <h3>Cancelled bookings</h3>
      <BookingTable rows={cancelled} empty="No cancelled bookings." />

      <details style={{ marginTop: 20 }} open={sp.edit === "1"}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Edit customer</summary>
        <CustomerForm c={c} />
      </details>
    </>
  );
}
