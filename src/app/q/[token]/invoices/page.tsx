import { label } from "@/lib/calendar";
import { portalFor, portalVisits } from "@/lib/portalData";
import { COMPANY } from "@/lib/quoteTemplates";

export const dynamic = "force-dynamic";
const money = (n: number) => `$${n.toFixed(2)}`;

export default async function PortalInvoices({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { mine } = await portalFor(token);
  const { done } = await portalVisits(mine);
  const billed = done.filter((v) => v.amount != null);
  return (
    <div className="portal-page">
      <h1 className="portal-h1">Invoices</h1>
      {billed.length ? (
        <div className="portal-list">
          {billed.map((v) => (
            <div key={v.key} className="portal-row">
              <div style={{ flex: 1 }}>
                <div className="portal-row-title">Cleaning on {label(v.day, { month: "long", day: "numeric", year: "numeric" })}</div>
                <div className="portal-muted">{v.service ?? "Cleaning"}</div>
              </div>
              <strong>{money(v.amount!)}</strong>
            </div>
          ))}
        </div>
      ) : <div className="portal-empty">No invoices yet. They show here after your first cleaning.</div>}
      <p className="portal-muted" style={{ marginTop: 18 }}>Questions about a payment or need a copy of an invoice? Call us at {COMPANY.phone}.</p>
    </div>
  );
}
