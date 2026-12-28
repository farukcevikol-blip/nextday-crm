import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { cancelBooking } from "@/lib/bookings";
import { dateToDay, label, minutesLabel } from "@/lib/calendar";
import { addAttachments, deleteAttachment, resendQuote } from "@/lib/quotes";
import { FilePicker } from "@/components/FilePicker";
import { attachmentUrl, formatSize, isImage } from "@/lib/attachments";
import { addressLine } from "@/lib/geocode";
import { toView } from "@/lib/quoteView";
import { quoteEmail, quoteSms, formatDate } from "@/lib/quoteTemplates";

export const dynamic = "force-dynamic";

const cell = { verticalAlign: "top" as const };
const COLORS: Record<string, string> = { sent: "#0a7d32", test: "#8a6d00", blocked: "var(--danger)", failed: "var(--danger)" };

export default async function QuotePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const q = await prisma.quote.findUnique({
    where: { id },
    include: {
      lead: true,
      agent: true,
      booking: { include: { team: true } },
      messages: { orderBy: { createdAt: "desc" } },
      attachments: { select: { id: true, filename: true, mimeType: true, size: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!q) notFound();
  const view = toView(q);
  const email = quoteEmail(view);
  return (
    <>
      <h1>Quote · {q.lead.name ?? q.lead.phone ?? q.lead.email} · ${Number(q.price)}</h1>
      <p>
        {q.service}{q.package ? ` · ${q.package}` : ""} · {q.frequency}
        {q.bedrooms != null && ` · ${q.bedrooms} bed`}
        {q.bathrooms != null && ` · ${q.bathrooms} bath`}
        {q.serviceDate && ` · ${formatDate(q.serviceDate)}`} · Agent: {q.agent?.name ?? "–"}
      </p>
      <p>Phone: {q.lead.phone ?? "–"} · Email: {q.lead.email ?? "–"} {q.lead.smsOptOut && <strong style={{ color: "var(--danger)" }}>· opted out of texts</strong>}</p>
      {addressLine(q) && <p>Address: {addressLine(q)}</p>}

      <p>
        Customer link: <a href={view.link ?? "#"} target="_blank">{view.link}</a> ·{" "}
        {q.acceptedAt
          ? `✅ approved ${q.acceptedAt.toLocaleString("en-US", { timeZone: "America/New_York" })}`
          : q.viewedAt
            ? `👀 opened ${q.viewedAt.toLocaleString("en-US", { timeZone: "America/New_York" })}`
            : "not opened yet"}
      </p>
      {q.booking && q.booking.status !== "CANCELLED" && q.booking.serviceDate ? (
        <div className="card" style={{ maxWidth: 640, background: "#e6f6ed", borderColor: "#a6e0bf", display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <strong>📅 Booked:</strong> {label(dateToDay(q.booking.serviceDate), { weekday: "long", month: "long", day: "numeric" })}
            {q.booking.startMin != null && `, ${minutesLabel(q.booking.startMin)}`}
            {q.booking.durationMin != null && ` (${q.booking.durationMin / 60} h)`} · {q.booking.team?.name ?? "no team yet"}
            {q.booking.address && <div style={{ fontSize: 13 }}>{q.booking.address}</div>}
          </div>
          <a href={`/bookings/${q.booking.id}`}>Open booking</a>
          <form action={cancelBooking}>
            <input type="hidden" name="id" value={q.booking.id} />
            <button style={{ background: "#fff", color: "var(--danger)", border: "1px solid #fda29b" }}>Cancel booking</button>
          </form>
        </div>
      ) : (
        <p><a href={`/bookings/new?quote=${q.id}`} className="convert-btn big">📅 Convert to booking</a></p>
      )}
      {sp.error && <p style={{ color: "var(--danger)" }}>⚠️ {sp.error}</p>}
      <h3>Attachments</h3>
      {q.attachments.length === 0 ? <p>None yet.</p> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 12 }}>
          {q.attachments.map((a) => {
            const url = attachmentUrl("", q.token, a.id);
            return (
              <div key={a.id} className="card" style={{ width: 180, padding: 10, margin: 0 }}>
                <a href={url} target="_blank">
                  {isImage(a.mimeType)
                    ? <img src={url} alt={a.filename} style={{ width: "100%", height: 110, objectFit: "cover", borderRadius: 6 }} />
                    : <div style={{ height: 110, display: "grid", placeItems: "center", background: "#f2f4f7", borderRadius: 6, fontSize: 32 }}>📄</div>}
                </a>
                <div style={{ fontSize: 13, marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.filename}>{a.filename}</div>
                <div style={{ fontSize: 12, color: "#667085", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  {formatSize(a.size)}
                  <form action={deleteAttachment}>
                    <input type="hidden" name="id" value={a.id} />
                    <button className="link-danger" style={{ background: "none", border: 0, color: "var(--danger)", padding: 0, cursor: "pointer", fontSize: 12 }}>Remove</button>
                  </form>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <form action={addAttachments} className="card" style={{ maxWidth: 640, display: "flex", gap: 12, alignItems: "flex-start" }}>
        <input type="hidden" name="id" value={q.id} />
        <div style={{ flex: 1 }}><FilePicker /></div>
        <button type="submit">Add files</button>
      </form>
      <p style={{ fontSize: 13, color: "#667085" }}>The customer sees these on their quote page. Send the quote again to include new files in the email.</p>
      <h3>Sent messages</h3>
      {q.messages.length === 0 ? <p>None yet.</p> : (
        <table>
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
      <p className="card" style={{ background: "#e9f5f3", maxWidth: 420, borderRadius: 18 }}>{quoteSms(view)}</p>
      <h3>Email preview: {email.subject}</h3>
      <div className="card" style={{ maxWidth: 640 }} dangerouslySetInnerHTML={{ __html: email.html }} />
    </>
  );
}
