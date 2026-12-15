import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { whatsappConfigured } from "@/lib/whatsapp";
import { stripeConfigured } from "@/lib/stripe";
import { HELP } from "@/lib/waBot";
import { addWhatsAppStaff, removeWhatsAppStaff, toggleWhatsAppCharge, tryWhatsAppCommand } from "@/lib/whatsappActions";

export const dynamic = "force-dynamic";

export default async function WhatsAppSettings({ searchParams }: { searchParams: Promise<{ error?: string; reply?: string }> }) {
  const sp = await searchParams;
  const [staff, log] = await Promise.all([
    prisma.whatsAppStaff.findMany({ orderBy: { name: "asc" } }),
    prisma.whatsAppMessage.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  const names = new Map(staff.map((s) => [s.phone, s.name]));
  const appUrl = (process.env.APP_URL ?? "https://nextday-crm.vercel.app").replace(/\/$/, "");
  return (
    <>
      <h1>WhatsApp assistant</h1>
      <p className="muted-s">Office staff send short commands to the assistant's WhatsApp number. Only the numbers below get an answer.</p>
      {sp.error && <p style={{ color: "#b42318", fontWeight: 600 }}>⚠️ {sp.error}</p>}

      <div className="card" style={{ maxWidth: 720 }}>
        <h2>Setup</h2>
        {whatsappConfigured() ? (
          <p><strong>✓ Connected.</strong> Webhook URL: <code>{appUrl}/api/webhooks/whatsapp</code></p>
        ) : (
          <>
            <p>Not connected yet (test mode: you can try commands below, nothing is sent on WhatsApp).</p>
            <ol className="muted-s">
              <li>Meta Business → WhatsApp → add the assistant's phone number (one not used on WhatsApp).</li>
              <li>Webhook URL: <code>{appUrl}/api/webhooks/whatsapp</code>, subscribe to <em>messages</em>.</li>
              <li>In Vercel add <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_APP_SECRET</code>, <code>WHATSAPP_VERIFY_TOKEN</code>, then redeploy.</li>
            </ol>
          </>
        )}
        <p className="muted-s">
          Charging: {stripeConfigured() ? <strong>✓ Stripe connected.</strong> : <>add <code>STRIPE_SECRET_KEY</code> (the Stripe account Launch27 uses) in Vercel.</>}{" "}
          The card is found by the customer's email. Staff must reply YES before anything is charged, and a booking is never charged twice from here.
        </p>
      </div>

      <div className="card" style={{ maxWidth: 720 }}>
        <h2>Staff who can use it</h2>
        {staff.length ? (
          <table>
            <thead><tr><th>Name</th><th>WhatsApp number</th><th>Can charge</th><th></th></tr></thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{formatPhone(s.phone)}</td>
                  <td>
                    <form action={toggleWhatsAppCharge}><input type="hidden" name="id" value={s.id} /><button>{s.canCharge ? "Yes" : "No"}</button></form>
                  </td>
                  <td><form action={removeWhatsAppStaff}><input type="hidden" name="id" value={s.id} /><button>Remove</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="muted-s">Nobody yet.</p>}
        <form action={addWhatsAppStaff} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 12 }}>
          <input name="name" placeholder="Name" required />
          <input name="phone" placeholder="Phone, e.g. 703 555 0123" required />
          <label><input type="checkbox" name="canCharge" /> Can charge</label>
          <button>Add</button>
        </form>
      </div>

      <div className="card" style={{ maxWidth: 720 }}>
        <h2>Try a command</h2>
        <pre className="muted-s" style={{ whiteSpace: "pre-wrap" }}>{HELP}</pre>
        <p className="muted-s">Careful: <em>otw</em> really texts the customer once SMS is connected. <em>charge</em> only works from WhatsApp.</p>
        <form action={tryWhatsAppCommand} style={{ display: "flex", gap: 8 }}>
          <input name="text" placeholder="e.g. today" style={{ flex: 1 }} />
          <button>Send</button>
        </form>
        {sp.reply && <pre style={{ whiteSpace: "pre-wrap", background: "#f0faf4", padding: 10, borderRadius: 8 }}>{sp.reply}</pre>}
      </div>

      <div className="card" style={{ maxWidth: 720 }}>
        <h2>Recent messages</h2>
        {log.length ? (
          <table>
            <thead><tr><th>Time</th><th>Who</th><th></th><th>Message</th></tr></thead>
            <tbody>
              {log.map((m) => (
                <tr key={m.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{m.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                  <td>{m.phone === "crm-test" ? "CRM test" : names.get(m.phone) ?? formatPhone(m.phone)}</td>
                  <td>{m.direction === "in" ? "→" : "←"}{m.status === "ignored" ? " (unknown number, ignored)" : m.status === "failed" ? ` ⚠️ ${m.error ?? ""}` : ""}</td>
                  <td style={{ whiteSpace: "pre-wrap" }}>{m.body}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="muted-s">No messages yet.</p>}
      </div>
    </>
  );
}
