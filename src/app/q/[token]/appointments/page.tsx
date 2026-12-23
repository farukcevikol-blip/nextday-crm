import { label, minutesLabel } from "@/lib/calendar";
import { portalFor, portalVisits, type Visit } from "@/lib/portalData";
import { COMPANY } from "@/lib/quoteTemplates";

export const dynamic = "force-dynamic";

function Row({ v }: { v: Visit }) {
  const time = v.startMin != null ? `${minutesLabel(v.startMin)}${v.durationMin ? ` – ${minutesLabel(v.startMin + v.durationMin)}` : ""}` : "Time to be confirmed";
  return (
    <div className="portal-row">
      <div className="portal-date">
        <span>{label(v.day, { month: "short" })}</span>
        <strong>{label(v.day, { day: "numeric" })}</strong>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="portal-row-title">{label(v.day, { weekday: "long", month: "long", day: "numeric" })} · {time}</div>
        <div className="portal-muted">{[v.service, v.frequency].filter(Boolean).join(" · ")}</div>
        {v.address && <div className="portal-muted">{v.address}</div>}
      </div>
      {v.status === "cancelled" && <span className="portal-pill bad">Cancelled</span>}
      {v.status === "done" && <span className="portal-pill ok">Completed</span>}
    </div>
  );
}

export default async function PortalAppointments({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { mine } = await portalFor(token);
  const v = await portalVisits(mine);
  return (
    <div className="portal-page">
      <h1 className="portal-h1">Appointments</h1>
      <h2 className="portal-h2">Upcoming</h2>
      {v.upcoming.length ? <div className="portal-list">{v.upcoming.map((x) => <Row key={x.key} v={x} />)}</div> : (
        <div className="portal-empty">No upcoming appointments. <a href={`/q/${token}/requests?new=1`}>Request a cleaning</a> or call us at {COMPANY.phone}.</div>
      )}
      {v.done.length > 0 && <><h2 className="portal-h2">Past</h2><div className="portal-list">{v.done.slice(0, 20).map((x) => <Row key={x.key} v={x} />)}</div></>}
      {v.cancelled.length > 0 && <><h2 className="portal-h2">Cancelled</h2><div className="portal-list">{v.cancelled.slice(0, 10).map((x) => <Row key={x.key} v={x} />)}</div></>}
      <p className="portal-muted" style={{ marginTop: 18 }}>Need to change a date? <a href={`/q/${token}/requests?new=1`}>Send us a request</a> or call {COMPANY.phone}.</p>
    </div>
  );
}
