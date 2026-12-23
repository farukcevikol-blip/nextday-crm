import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { sendLeadText } from "@/lib/textActions";
import { smsConfigured } from "@/lib/messaging";
import { formatPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { sent: "Delivered to carrier", test: "Test mode (not sent)", blocked: "Not sent", failed: "Failed", received: "" };

export default async function LeadTexts({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: { agent: true, messages: { where: { channel: "sms" }, orderBy: { createdAt: "asc" } } },
  });
  if (!lead) notFound();
  const customer = await prisma.customer.findFirst({ where: { leadId: lead.id } });

  return (
    <>
      <h1 style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <a href="/leads" style={{ color: "inherit" }}>Leads</a>
        <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: 20 }}>
          / Texts with {lead.name ?? formatPhone(lead.phone)}
        </span>
      </h1>
      <p className="muted-s" style={{ marginTop: -6 }}>
        {formatPhone(lead.phone)}
        {lead.agent && ` · Agent: ${lead.agent.name}`}
        {customer && <> · <a href={`/customers/${customer.id}`}>Customer page</a></>}
        {lead.smsOptOut && <strong style={{ color: "var(--danger)" }}> · Customer replied STOP (opted out)</strong>}
      </p>
      {!smsConfigured() && (
        <p className="card" style={{ background: "#fffaeb", borderColor: "#fedf89", maxWidth: 720 }}>
          Test mode: Twilio is not connected yet, so texts are saved here but not sent to the customer.
        </p>
      )}

      <div className="card chat">
        {lead.messages.length === 0 && <p className="muted-s" style={{ textAlign: "center" }}>No texts yet. Write the first message below.</p>}
        {lead.messages.map((m) => {
          const inbound = m.direction === "in";
          return (
            <div key={m.id} className={`bubble-row ${inbound ? "in" : "out"}`}>
              <div className={`bubble ${inbound ? "in" : "out"} ${m.status === "blocked" || m.status === "failed" ? "bad" : ""}`}>
                <div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div>
              </div>
              <div className="bubble-meta">
                {m.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}
                {m.via === "zoom"
                  ? ` · Zoom${!inbound && m.senderName ? ` (${m.senderName})` : ""}`
                  : !inbound && STATUS[m.status] && ` · ${STATUS[m.status]}`}
                {m.error && ` · ${m.error}`}
                {m.quoteId && <> · <a href={`/quotes/${m.quoteId}`}>quote</a></>}
              </div>
            </div>
          );
        })}
      </div>

      {sp.error && <p style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ Not sent: {sp.error}</p>}
      <form action={sendLeadText} className="card chat-form">
        <input type="hidden" name="leadId" value={lead.id} />
        <textarea name="body" rows={3} maxLength={1000} placeholder={lead.phone ? "Type a text message…" : "No phone number"} disabled={!lead.phone || lead.smsOptOut} required />
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
          {!lead.smsConsent && (
            <label className="muted-s"><input type="checkbox" name="smsConsent" /> Customer agreed to receive texts</label>
          )}
          <span className="muted-s" style={{ marginLeft: "auto" }}>Texts go out 8am–8pm Eastern only.</span>
          <button type="submit" disabled={!lead.phone || lead.smsOptOut}>Send text</button>
        </div>
      </form>
    </>
  );
}
