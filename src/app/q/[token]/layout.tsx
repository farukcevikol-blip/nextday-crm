import { prisma } from "@/lib/db";
import { COMPANY } from "@/lib/quoteTemplates";
import { PortalNav } from "@/components/PortalNav";
import { portalFor, portalVisits } from "@/lib/portalData";

export const dynamic = "force-dynamic";

/** Customer portal around the quote link: quotes, appointments, invoices, requests, contact, refer a friend. */
export default async function PortalLayout({ children, params }: { children: React.ReactNode; params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { lead, customer, mine } = await portalFor(token);
  const [quotes, visits] = await Promise.all([prisma.quote.count({ where: { leadId: lead.id } }), portalVisits(mine)]);
  const name = customer?.name ?? lead.name;
  return (
    <div className="portal">
      <aside className="portal-side">
        <img src="/logo.webp" alt={COMPANY.name} className="portal-logo" />
        <div className="portal-co">{COMPANY.name}</div>
        {name && <div className="portal-who">Hi, {name.split(/\s+/)[0]}</div>}
        <PortalNav base={`/q/${token}`} counts={{ quotes, appointments: visits.upcoming.length }} />
      </aside>
      <main className="portal-main">{children}</main>
    </div>
  );
}
