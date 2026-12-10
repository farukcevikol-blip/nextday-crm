import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const cell = { padding: "6px 12px", borderBottom: "1px solid #eee", verticalAlign: "middle" as const };
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default async function RecordingsPage({
  searchParams,
}: {
  searchParams: Promise<{ lead?: string; agent?: string }>;
}) {
  const { lead, agent } = await searchParams;
  const recs = await prisma.recording.findMany({
    where: { ...(lead ? { leadId: lead } : {}), ...(agent ? { agentId: agent } : {}) },
    include: { agent: true, lead: true },
    orderBy: { startedAt: "desc" },
    take: 100,
  });
  return (
    <>
      <h1>Call recordings</h1>
      {(lead || agent) && <p><a href="/recordings">Show all</a></p>}
      {recs.length === 0 && <p>No recordings yet. They appear here a few minutes after a recorded call ends.</p>}
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            {["Date", "Agent", "Customer", "Direction", "Length", "Listen"].map((h) => (
              <th key={h} style={{ ...cell, textAlign: "left" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {recs.map((r) => (
            <tr key={r.id}>
              <td style={cell}>{r.startedAt.toLocaleString("en-US", { timeZone: "America/New_York" })}</td>
              <td style={cell}>{r.agent?.name ?? r.ownerName ?? "–"}</td>
              <td style={cell}>{r.lead?.name ?? r.customerNumber ?? "–"}</td>
              <td style={cell}>{r.direction ?? "–"}</td>
              <td style={cell}>{fmt(r.durationSec)}</td>
              <td style={cell}>
                <audio controls preload="none" src={`/api/recordings/${r.id}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
