import { prisma } from "@/lib/db";
import { portalFor } from "@/lib/portalData";

export const dynamic = "force-dynamic";
const money = (n: unknown) => `$${Number(n).toFixed(2).replace(/\.00$/, "")}`;
const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "medium" });

export default async function PortalQuotes({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { lead } = await portalFor(token);
  const quotes = await prisma.quote.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "desc" } });
  return (
    <div className="portal-page">
      <h1 className="portal-h1">Quotes</h1>
      <div className="portal-list">
        {quotes.map((q) => (
          <a key={q.id} href={`/q/${q.token}`} className="portal-row">
            <div>
              <div className="portal-row-title">{q.package ?? q.service}</div>
              <div className="portal-muted">{q.frequency} · Sent {day(q.createdAt)}</div>
            </div>
            <div className="portal-row-end">
              <strong>{money(q.price)}</strong>
              <span className={q.acceptedAt ? "portal-pill ok" : "portal-pill"}>{q.acceptedAt ? "Approved" : "Awaiting approval"}</span>
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}
