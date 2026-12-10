import { prisma } from "@/lib/db";
import type { LeadStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

const STATUSES: LeadStatus[] = ["NEW", "QUOTED", "FOLLOW_UP", "BOOKED", "LOST", "NURTURE"];
const cell = { padding: "6px 12px", borderBottom: "1px solid #eee" };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const s = (await searchParams).status as LeadStatus | undefined;
  const status = s && STATUSES.includes(s) ? s : undefined;
  const leads = await prisma.lead.findMany({
    where: status ? { status } : {},
    include: { agent: true, _count: { select: { calls: true, recordings: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return (
    <>
      <h1>Leads {status ? `· ${status}` : ""}</h1>
      <p>
        <a href="/leads">All</a>
        {STATUSES.map((x) => (
          <span key={x}> · <a href={`/leads?status=${x}`}>{x}</a></span>
        ))}
      </p>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>{["Created", "Name", "Phone", "Email", "Source", "Status", "Quote", "Agent", "Calls", "Recordings"].map((h) => <th key={h} style={{ ...cell, textAlign: "left" }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <tr key={l.id}>
              <td style={cell}>{l.createdAt.toLocaleDateString("en-US", { timeZone: "America/New_York" })}</td>
              <td style={cell}>{l.name ?? "–"}</td>
              <td style={cell}>{l.phone ?? "–"}</td>
              <td style={cell}>{l.email ?? "–"}</td>
              <td style={cell}>{l.source}</td>
              <td style={cell}>{l.status}</td>
              <td style={cell}>{l.quotedPrice ? `$${l.quotedPrice}` : "–"}</td>
              <td style={cell}>{l.agent?.name ?? "–"}</td>
              <td style={cell}>{l._count.calls}</td>
              <td style={cell}>
                {l._count.recordings ? <a href={`/recordings?lead=${l.id}`}>🎧 {l._count.recordings}</a> : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
