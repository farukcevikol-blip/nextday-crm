import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const cell = { padding: "6px 12px", borderBottom: "1px solid #eee" };

function status(ms: { channel: string; status: string }[], ch: string) {
  const m = ms.find((x) => x.channel === ch);
  if (!m) return "–";
  return m.status === "sent" ? "✅ sent" : m.status === "test" ? "🧪 test" : `⚠️ ${m.status}`;
}

export default async function QuotesPage() {
  const quotes = await prisma.quote.findMany({
    include: { lead: true, agent: true, messages: { orderBy: { createdAt: "desc" }, select: { channel: true, status: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return (
    <>
      <h1>Quotes <a href="/quotes/new" style={{ fontSize: 16, marginLeft: 16 }}>+ New quote</a></h1>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>{["Created", "Customer", "Service", "Price", "Agent", "Email", "Text", "Customer", "Lead status"].map((h) => <th key={h} style={{ ...cell, textAlign: "left" }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {quotes.map((q) => (
            <tr key={q.id}>
              <td style={cell}><a href={`/quotes/${q.id}`}>{q.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" })}</a></td>
              <td style={cell}>{q.lead.name ?? q.lead.phone ?? q.lead.email}</td>
              <td style={cell}>{q.service} · {q.frequency}</td>
              <td style={cell}>${Number(q.price)}</td>
              <td style={cell}>{q.agent?.name ?? "–"}</td>
              <td style={cell}>{status(q.messages, "email")}</td>
              <td style={cell}>{status(q.messages, "sms")}</td>
              <td style={cell}>{q.acceptedAt ? "✅ approved" : q.viewedAt ? "👀 opened" : "–"}</td>
              <td style={cell}>{q.lead.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
