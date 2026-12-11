import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { resendQuote } from "@/lib/quotes";
import { toView } from "@/lib/quoteView";
import { quoteEmail, quoteSms, formatDate } from "@/lib/quoteTemplates";

export const dynamic = "force-dynamic";

const cell = { padding: "6px 12px", borderBottom: "1px solid #eee", verticalAlign: "top" as const };
const COLORS: Record<string, string> = { sent: "#0a7d32", test: "#8a6d00", blocked: "#b00020", failed: "#b00020" };

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = await prisma.quote.findUnique({
    where: { id },
    include: { lead: true, agent: true, messages: { orderBy: { createdAt: "desc" } } },
  });
  if (!q) notFound();
  const view = toView(q);
  const email = quoteEmail(view);
  return (
    <>
      <h1>Quote · {q.lead.name ?? q.lead.phone ?? q.lead.email} · ${Number(q.price)}</h1>
      <p>
        {q.service} · {q.frequency}
        {q.bedrooms != null && ` · ${q.bedrooms} bed`}
        {q.bathrooms != null && ` · ${q.bathrooms} bath`}
        {q.serviceDate && ` · ${formatDate(q.serviceDate)}`} · Agent: {q.agent?.name ?? "–"}
      </p>
      <p>Phone: {q.lead.phone ?? "–"} · Email: {q.lead.email ?? "–"} {q.lead.smsOptOut && <strong style={{ color: "#b00020" }}>· opted out of texts</strong>}</p>

      <p>
        Customer link: <a href={view.link ?? "#"} target="_blank">{view.link}</a> ·{" "}
        {q.acceptedAt
          ? `✅ approved ${q.acceptedAt.toLocaleString("en-US", { timeZone: "America/New_York" })}`
          : q.viewedAt
            ? `👀 opened ${q.viewedAt.toLocaleString("en-US", { timeZone: "America/New_York" })}`
            : "not opened yet"}
      </p>
      <h3>Sent messages</h3>
      {q.messages.length === 0 ? <p>None yet.</p> : (
        <table style={{ borderCollapse: "collapse" }}>
          <tbody>
            {q.messages.map((m) => (
              <tr key={m.id}>
                <td style={cell}>{m.createdAt.toLocaleString("en-US", { timeZone: "America/New_York" })}</td>
                <td style={cell}>{m.channel.toUpperCase()}</td>
                <td style={cell}>{m.to}</td>
                <td style={{ ...cell, color: COLORS[m.status] ?? "#222", fontWeight: 600 }}>
                  {m.status === "test" ? "test (not sent)" : m.status}
                </td>
                <td style={cell}>{m.error ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div style={{ display: "flex", gap: 16, marginTop: 12 }}>
        <form action={resendQuote}>
          <input type="hidden" name="id" value={q.id} />
          <input type="hidden" name="channel" value="email" />
          <button disabled={!q.lead.email}>Send email again</button>
        </form>
        <form action={resendQuote}>
          <input type="hidden" name="id" value={q.id} />
          <input type="hidden" name="channel" value="sms" />
          {!q.lead.smsConsent && <label><input type="checkbox" name="smsConsent" /> Customer agreed to texts </label>}
          <button disabled={!q.lead.phone}>Send text again</button>
        </form>
      </div>

      <h3>Text preview</h3>
      <p style={{ background: "#f1f3f4", padding: 10, maxWidth: 420, borderRadius: 12 }}>{quoteSms(view)}</p>
      <h3>Email preview: {email.subject}</h3>
      <div style={{ border: "1px solid #ddd", padding: 16, maxWidth: 600 }} dangerouslySetInnerHTML={{ __html: email.html }} />
    </>
  );
}
