import { qbConfigured, qbConnection, qbRedirectUri } from "@/lib/quickbooks";
import { disconnectQuickBooks } from "@/lib/invoiceActions";

export const dynamic = "force-dynamic";

export default async function QuickBooksSettings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const c = await qbConnection();
  return (
    <>
      <h1>QuickBooks</h1>
      <p className="muted-s">Help with QuickBooks in this CRM: email <a href="mailto:info@nextdaycleaning.com">info@nextdaycleaning.com</a>. When an error mentions an intuit_tid, include it in your message.</p>
      {sp.ok && <p style={{ color: "var(--brand-dark)", fontWeight: 600 }}>✓ Connected to QuickBooks.</p>}
      {sp.error && <p style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ {sp.error}</p>}
      <div className="card" style={{ maxWidth: 720 }}>
        {c ? (
          <>
            <p><strong>Connected</strong> to {c.companyName ?? "your QuickBooks company"} since {c.connectedAt.toLocaleDateString("en-US", { timeZone: "America/New_York" })}.</p>
            <p className="muted-s">
              Open a booking and press <em>Send invoice</em>. QuickBooks emails the invoice with a Pay now button
              (card or bank transfer, needs QuickBooks Payments turned on). When the customer pays, the booking shows <em>Paid</em>.
            </p>
            <form action={disconnectQuickBooks}><button>Disconnect</button></form>
          </>
        ) : qbConfigured() ? (
          <>
            <p>Connect your QuickBooks Online company to send invoices from bookings and see when they are paid.</p>
            <a href="/api/quickbooks/connect" className="bk-btn" style={{ display: "inline-block", padding: "10px 18px" }}>Connect to QuickBooks</a>
          </>
        ) : (
          <>
            <p>QuickBooks keys are not set yet.</p>
            <ol className="muted-s">
              <li>developer.intuit.com → create an app (QuickBooks Online and Payments, scope Accounting).</li>
              <li>Add this Redirect URI to the app: <code>{qbRedirectUri()}</code></li>
              <li>In Vercel → Settings → Environment Variables add <code>QB_CLIENT_ID</code> and <code>QB_CLIENT_SECRET</code>, then redeploy.</li>
            </ol>
          </>
        )}
      </div>
    </>
  );
}
