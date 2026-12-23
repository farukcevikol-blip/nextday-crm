import { searchAll } from "@/lib/search";
import { formatPhone } from "@/lib/phone";
import { dateToDay, label, minutesLabel } from "@/lib/calendar";
import { statusLabel } from "@/lib/leadStatus";

export const dynamic = "force-dynamic";

const when = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });

/** One search box for leads, customers and bookings (top bar). */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").trim();
  const { leads, customers, bookings } = await searchAll(q);
  const none = q.length >= 2 && !leads.length && !customers.length && !bookings.length;
  return (
    <>
      <h1>Search{q ? <span className="h1-sub">“{q}”</span> : null}</h1>
      {q.length < 2 && <p className="muted-s">Type a name, phone number, email or Launch27 booking number in the search box at the top.</p>}
      {none && <div className="card empty">Nothing found for “{q}”.</div>}

      {leads.length > 0 && (
        <section className="search-group">
          <h2>Leads <span className="count">{leads.length}</span></h2>
          <table>
            <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Status</th><th>Agent</th><th>Created</th></tr></thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id}>
                  <td><a href={`/leads/${l.id}`}><strong>{l.name ?? "No name"}</strong></a></td>
                  <td>{formatPhone(l.phone)}</td>
                  <td>{l.email ?? "–"}</td>
                  <td><span className={`badge ${l.status}`}>{statusLabel(l.status)}</span></td>
                  <td>{l.agent?.name ?? "–"}</td>
                  <td>{when(l.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {customers.length > 0 && (
        <section className="search-group">
          <h2>Customers <span className="count">{customers.length}</span></h2>
          <table>
            <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th></tr></thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td><a href={`/customers/${c.id}`}><strong>{c.name ?? "No name"}</strong></a></td>
                  <td>{formatPhone(c.phone)}</td>
                  <td>{c.email ?? "–"}</td>
                  <td>{[c.address, c.city].filter(Boolean).join(", ") || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {bookings.length > 0 && (
        <section className="search-group">
          <h2>Bookings <span className="count">{bookings.length}</span></h2>
          <table>
            <thead><tr><th>Service date</th><th>Customer</th><th>Service</th><th>Team</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>
              {bookings.map((b) => {
                const who = b.customer ?? b.lead;
                return (
                  <tr key={b.id}>
                    <td>
                      <a href={`/bookings/${b.id}`}>{b.serviceDate ? label(dateToDay(b.serviceDate), { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "–"}</a>
                      {b.startMin != null && <div className="muted-s">{minutesLabel(b.startMin)}</div>}
                    </td>
                    <td>{who?.name ?? "–"}<div className="muted-s">{formatPhone(who?.phone)}</div></td>
                    <td>{b.package ?? b.serviceType ?? "–"}<div className="muted-s">{b.frequency ?? ""}</div></td>
                    <td>{b.team?.name ?? "–"}</td>
                    <td><strong>{b.amount != null ? `$${Number(b.amount).toFixed(2)}` : "–"}</strong></td>
                    <td><span className={`badge ${b.status === "CANCELLED" ? "LOST" : "BOOKED"}`}>{b.status.toLowerCase()}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
