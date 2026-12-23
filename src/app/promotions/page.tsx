import type { LeadStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { promotionAudience } from "@/lib/promotions";
import { sendPromotion } from "@/lib/promotionActions";
import { statusLabel } from "@/lib/leadStatus";
import { formatPhone } from "@/lib/phone";
import { emailConfigured, smsConfigured } from "@/lib/messaging";

export const dynamic = "force-dynamic";
// A bulk send can take a while (texts go one by one).
export const maxDuration = 300;

const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });

export default async function PromotionsPage({ searchParams }: { searchParams: Promise<{ error?: string; show?: string; type?: string }> }) {
  const sp = await searchParams;
  const audience = await promotionAudience();
  const emailN = audience.filter((l) => l.canEmail).length;
  const smsN = audience.filter((l) => l.canSms).length;
  const show = sp.show === "email" ? "email" : sp.show === "sms" ? "sms" : "all";
  const type = sp.type === "email" || sp.type === "sms" || sp.type === "both" ? sp.type : null;
  const TYPES = [
    { key: "email", title: "Email one-time", text: "Send one email to everyone on the list.", n: `${emailN} people`, icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></> },
    { key: "sms", title: "Text message", text: "Send one text to everyone who agreed to get texts.", n: `${smsN} people`, icon: <><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10 18.5h4" /></> },
    { key: "both", title: "Email + text", text: "Send the same deal by email and by text.", n: `${audience.length} people`, icon: <><path d="M4 5h16v11H8l-4 4z" /><path d="M8 9h8M8 12h5" /></> },
  ] as const;
  const list = audience.filter((l) => (show === "email" ? l.canEmail : show === "sms" ? l.canSms : true));
  const promos = await prisma.promotion.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { messages: { select: { channel: true, status: true } } },
  });

  return (
    <>
      <h1>Promotions</h1>
      <p className="muted-s">
        Weekly or monthly deals for every lead who is <strong>not a recurring customer</strong>. When a customer becomes recurring (status Recurring, or a weekly / biweekly / monthly booking), they drop off this list by themselves and get no deals.
      </p>
      <div className="stats">
        <a href="/promotions" className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Non-recurring leads</div><div className="value">{audience.length}</div></a>
        <a href="/promotions?show=email" className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Can get email</div><div className="value">{emailN}</div></a>
        <a href="/promotions?show=sms" className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Can get texts (consent)</div><div className="value">{smsN}</div></a>
      </div>

      <h2>New campaign</h2>
      <div className="type-cards">
        {TYPES.map((t) => (
          <a key={t.key} href={`/promotions?type=${t.key}#send`} className={`type-card${type === t.key ? " active" : ""}`}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">{t.icon}</svg>
            <strong>{t.title}</strong>
            <span>{t.text}</span>
            <span className="type-n">{t.n}</span>
            <span className="type-btn">Select</span>
          </a>
        ))}
      </div>

      {type && (
      <div className="card" id="send">
        <h2 style={{ marginTop: 0 }}>{TYPES.find((t) => t.key === type)?.title}<a href="/promotions" className="muted-s" style={{ fontWeight: 500, marginLeft: "auto" }}>← Change type</a></h2>
        {sp.error && <p style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ Not sent: {sp.error}</p>}
        {(!emailConfigured() || !smsConfigured()) && (
          <p className="muted-s">Test mode for {[!emailConfigured() && "email", !smsConfigured() && "texts"].filter(Boolean).join(" and ")}: messages are saved in the CRM but not really sent until Resend / Twilio are set up.</p>
        )}
        <form action={sendPromotion} style={{ display: "grid", gap: 12, maxWidth: 640 }}>
          <label>Name (only you see it)<br /><input name="name" placeholder="December week 2 deal" required style={{ width: "100%" }} /></label>
          <input type="hidden" name="channel" value={type ?? "email"} />
          {type !== "sms" && <label>Email subject<br /><input name="subject" placeholder="{name}, 15% off your cleaning this week" style={{ width: "100%" }} /></label>}
          <label>Message<br />
            <textarea name="body" rows={6} required style={{ width: "100%" }} placeholder={"Hi {name}! This week only: 15% off any cleaning booked by Sunday. Call (202) 615-7744 to book."} />
          </label>
          <p className="muted-s" style={{ margin: 0 }}>
            {"{name}"} becomes the customer&apos;s first name. Texts get &quot;Reply STOP to opt out&quot; added and go out only 8am–8pm Eastern, max 3 texts per person per day. Emails get an unsubscribe link.
          </p>
          <label><input type="checkbox" name="confirm" />I checked the message; send it to everyone on the list now.</label>
          <div><button type="submit">Send deal</button></div>
        </form>
      </div>
      )}

      {promos.length > 0 && (
        <>
          <h2>Sent deals</h2>
          <table>
            <thead>
              <tr><th style={{ textAlign: "left" }}>Date</th><th style={{ textAlign: "left" }}>Name</th><th style={{ textAlign: "left" }}>By</th><th style={{ textAlign: "right" }}>Emails</th><th style={{ textAlign: "right" }}>Texts</th><th style={{ textAlign: "right" }}>Not sent</th></tr>
            </thead>
            <tbody>
              {promos.map((p) => {
                const ok = (c: string) => p.messages.filter((m) => m.channel === c && (m.status === "sent" || m.status === "test")).length;
                return (
                  <tr key={p.id}>
                    <td>{day(p.createdAt)}</td>
                    <td><a href={`/promotions/${p.id}`}>{p.name}</a></td>
                    <td>{p.channel === "both" ? "Email + text" : p.channel === "sms" ? "Text" : "Email"}</td>
                    <td style={{ textAlign: "right" }}>{ok("email")}</td>
                    <td style={{ textAlign: "right" }}>{ok("sms")}</td>
                    <td style={{ textAlign: "right" }}>{p.messages.filter((m) => m.status === "blocked" || m.status === "failed").length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      <h2>Who gets deals</h2>
      <div className="pills">
        <a href="/promotions" className={show === "all" ? "active" : ""}>All ({audience.length})</a>
        <a href="/promotions?show=email" className={show === "email" ? "active" : ""}>Email ({emailN})</a>
        <a href="/promotions?show=sms" className={show === "sms" ? "active" : ""}>Text ({smsN})</a>
      </div>
      <table>
        <thead>
          <tr><th style={{ textAlign: "left" }}>Name</th><th style={{ textAlign: "left" }}>Phone</th><th style={{ textAlign: "left" }}>Email</th><th style={{ textAlign: "left" }}>Status</th><th style={{ textAlign: "left" }}>Lead since</th><th>Email</th><th>Text</th></tr>
        </thead>
        <tbody>
          {list.slice(0, 1000).map((l) => (
            <tr key={l.id}>
              <td>{l.name || "–"}</td>
              <td>{formatPhone(l.phone) || "–"}</td>
              <td>{l.email || "–"}</td>
              <td><span className={`badge ${l.status}`}>{statusLabel(l.status as LeadStatus)}</span></td>
              <td>{day(l.createdAt)}</td>
              <td style={{ textAlign: "center" }} title={l.canEmail ? "Gets emails" : "No email or unsubscribed"}>{l.canEmail ? "✓" : "–"}</td>
              <td style={{ textAlign: "center" }} title={l.canSms ? "Gets texts" : "No SMS consent, no phone, or replied STOP"}>{l.canSms ? "✓" : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length > 1000 && <p className="muted-s">Showing the newest 1,000 of {list.length}. All of them get the deal.</p>}
    </>
  );
}
