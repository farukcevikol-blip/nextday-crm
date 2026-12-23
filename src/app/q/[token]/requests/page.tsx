import { prisma } from "@/lib/db";
import { portalFor } from "@/lib/portalData";
import { sendPortalRequest } from "@/lib/portal";

export const dynamic = "force-dynamic";
const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "medium" });
const SERVICES = ["Another cleaning", "Change my appointment", "Deep cleaning", "Move in / move out cleaning", "Question"];

export default async function PortalRequests({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ new?: string; sent?: string; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const { lead } = await portalFor(token);
  const list = await prisma.portalRequest.findMany({ where: { leadId: lead.id, kind: "request" }, orderBy: { createdAt: "desc" } });
  const showForm = sp.new === "1" || (!list.length && !sp.sent);
  return (
    <div className="portal-page">
      <h1 className="portal-h1">Requests</h1>
      {sp.sent && <div className="portal-ok">✅ Thank you! We got your request and will get back to you soon.</div>}
      {showForm ? (
        <form action={sendPortalRequest} className="portal-card portal-form">
          <input type="hidden" name="token" value={token} />
          <h2 className="portal-h2" style={{ marginTop: 0 }}>New request</h2>
          {sp.error && <p style={{ color: "var(--danger)" }}>Please tell us what you need.</p>}
          <label>What do you need?
            <select name="service" defaultValue={SERVICES[0]}>{SERVICES.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
          <label>Preferred date (optional) <input name="preferred" type="date" /></label>
          <label>Details <textarea name="details" rows={4} placeholder="Tell us a little about it" /></label>
          <button type="submit" className="portal-btn">Send request</button>
        </form>
      ) : (
        <a href={`/q/${token}/requests?new=1`} className="portal-btn-outline">＋ New Request</a>
      )}
      {list.length > 0 && (
        <div className="portal-list" style={{ marginTop: 18 }}>
          {list.map((r) => (
            <div key={r.id} className="portal-row">
              <div style={{ flex: 1 }}>
                <div className="portal-row-title">{r.service ?? "Request"}{r.preferred ? ` · ${r.preferred}` : ""}</div>
                {r.details && <div className="portal-muted" style={{ whiteSpace: "pre-wrap" }}>{r.details}</div>}
                <div className="portal-muted">Sent {day(r.createdAt)}</div>
              </div>
              <span className={r.handledAt ? "portal-pill ok" : "portal-pill"}>{r.handledAt ? "Done" : "Received"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
