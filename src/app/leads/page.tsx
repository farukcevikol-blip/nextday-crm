import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import type { LeadStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

const STATUSES: LeadStatus[] = ["NEW", "QUOTED", "FOLLOW_UP", "BOOKED", "LOST", "NURTURE"];
const cell = {};

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const s = (await searchParams).status as LeadStatus | undefined;
  const status = s && STATUSES.includes(s) ? s : undefined;
  const leads = await prisma.lead.findMany({
    where: status ? { status } : {},
    include: {
      agent: true,
      recordings: { orderBy: { startedAt: "desc" }, take: 1, select: { id: true } },
      // Missed queue rings are not calls the customer had; count answered legs and outbound attempts.
      _count: {
        select: {
          calls: { where: { OR: [{ answered: true }, { direction: "outbound" }] } },
          recordings: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return (
    <>
      <h1>Leads</h1>
      <div className="pills">
        <a href="/leads" className={!status ? "active" : ""}>All</a>
        {STATUSES.map((x) => (
          <a key={x} href={`/leads?status=${x}`} className={status === x ? "active" : ""}>{x.replace("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}</a>
        ))}
      </div>
      <table>
        <thead>
          <tr>{["Created", "Name", "Contact", "Source", "Status", "Quote", "Agent", "Calls", "Recordings"].map((h) => <th key={h} style={{ ...cell, textAlign: "left" }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <tr key={l.id}>
              <td style={{ whiteSpace: "nowrap" }}>{l.createdAt.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })}</td>
              <td style={cell}><strong>{l.name ?? "–"}</strong></td>
              <td>
                {formatPhone(l.phone)}
                {l.email && <div style={{ color: "var(--muted)", fontSize: 12 }}>{l.email}</div>}
              </td>
              <td style={cell}>{l.source}</td>
              <td style={cell}><span className={`badge ${l.status}`}>{l.status.replace("_", " ")}</span></td>
              <td style={{ whiteSpace: "nowrap" }}>{l.quotedPrice ? <strong>${Number(l.quotedPrice)} </strong> : null}<a href={`/quotes/new?lead=${l.id}`} title="New quote">＋ Quote</a></td>
              <td style={cell}>{l.agent?.name ?? "–"}</td>
              <td style={cell}>{l._count.calls}</td>
              <td style={cell}>
                {l.recordings[0] ? (
                  <>
                    <audio controls preload="none" src={`/api/recordings/${l.recordings[0].id}`} style={{ height: 32, width: 170 }} />
                    {l._count.recordings > 1 && (
                      <a href={`/recordings?lead=${l.id}`} style={{ marginLeft: 8 }}>+{l._count.recordings - 1} more</a>
                    )}
                  </>
                ) : (
                  "–"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
