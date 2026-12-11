import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { sent: "Sent", test: "Test mode (not really sent)", blocked: "Not sent", failed: "Failed" };

export default async function PromotionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await prisma.promotion.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: "asc" }, include: { lead: { select: { id: true, name: true } } } } },
  });
  if (!p) notFound();
  const count = (c: string, s: string) => p.messages.filter((m) => m.channel === c && m.status === s).length;
  return (
    <>
      <p><a href="/promotions">← Promotions</a></p>
      <h1>{p.name}</h1>
      <p className="muted-s">
        Sent {p.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} by {p.channel === "both" ? "email + text" : p.channel === "sms" ? "text" : "email"}
      </p>
      <div className="stats">
        {["email", "sms"].filter((c) => p.messages.some((m) => m.channel === c)).flatMap((c) =>
          ["sent", "test", "blocked", "failed"].filter((s) => count(c, s)).map((s) => (
            <div key={c + s} className="stat"><div className="label">{c === "sms" ? "Texts" : "Emails"}: {STATUS[s]}</div><div className="value">{count(c, s)}</div></div>
          )),
        )}
      </div>
      <div className="card">
        {p.subject && <p><strong>Subject:</strong> {p.subject}</p>}
        <div style={{ whiteSpace: "pre-wrap" }}>{p.body}</div>
      </div>
      <table>
        <thead><tr><th style={{ textAlign: "left" }}>Customer</th><th style={{ textAlign: "left" }}>To</th><th style={{ textAlign: "left" }}>By</th><th style={{ textAlign: "left" }}>Result</th></tr></thead>
        <tbody>
          {p.messages.map((m) => (
            <tr key={m.id}>
              <td>{m.lead ? <a href={`/leads/${m.lead.id}/${m.channel === "sms" ? "texts" : "emails"}`}>{m.lead.name || "Lead"}</a> : "–"}</td>
              <td>{m.to}</td>
              <td>{m.channel === "sms" ? "Text" : "Email"}</td>
              <td>{STATUS[m.status] ?? m.status}{m.error ? ` · ${m.error}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
