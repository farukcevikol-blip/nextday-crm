import { parseRange } from "@/lib/dateRange";
import { toCsv } from "@/lib/customerCsv";
import { easternDay, loadReport } from "@/lib/callReport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Reports page as CSV: one row per call per agent (same counting rules as the page). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sp = Object.fromEntries(url.searchParams) as { days?: string; from?: string; to?: string; agent?: string };
  const { since, until } = parseRange(sp);
  const { legs, lines, names, agg } = await loadReport(since, until, sp.agent || undefined);
  const byId = new Map(legs.map((l) => [l.id, l]));
  const rows = agg.merged
    .sort((a, b) => a.leg.startedAt.getTime() - b.leg.startedAt.getTime())
    .map((m) => {
      const l = byId.get(m.leg.id)!;
      const kind = l.direction === "outbound" ? "outgoing" : m.answered ? "incoming" : "missed ring";
      return [
        easternDay(l.startedAt),
        l.startedAt.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }),
        names.get(l.ownerId ?? l.ownerName ?? "?"),
        kind,
        l.direction === "outbound" ? (m.answered ? "yes" : "no") : "",
        m.group,
        lines.get(l.lineKey)?.name ?? l.lineName,
        l.customerNumber,
        String(m.sec),
        l.result,
      ];
    });
  const csv = toCsv(["Date", "Time", "Agent", "Type", "Connected", "Company · line", "Queue / number", "Customer number", "Seconds", "Zoom result"], rows);
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="call-report.csv"` },
  });
}
