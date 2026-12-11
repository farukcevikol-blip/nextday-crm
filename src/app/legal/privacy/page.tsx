export const metadata = { title: "Privacy Policy · Nextday CRM" };

export default function Privacy() {
  return (
    <div className="legal-wrap card">
      <h1>Privacy Policy</h1>
      <p className="muted-s">Nextday CRM · Next Day Cleaning · Last updated December 11, 2026</p>
      <p>Nextday CRM is an internal tool used only by Next Day Cleaning staff to manage customers, quotes, bookings and invoices. It is not offered to the public or to other businesses.</p>
      <h2>What we store</h2>
      <p>Customer names, phone numbers, email and service addresses, booking details, call and message history with our office, and invoice status. When connected to QuickBooks Online, the CRM creates customers and invoices in our own QuickBooks company and reads back invoice totals and balances so we can see whether a booking was paid.</p>
      <h2>How we use it</h2>
      <p>Only to schedule and deliver cleaning services, send quotes, invoices and service messages, and measure our office&apos;s performance. We do not sell or share personal information with third parties other than the service providers we use to run the CRM (hosting, database, email, text messaging and QuickBooks).</p>
      <h2>Payment information</h2>
      <p>The CRM never stores card or bank account numbers. Online payments are handled by QuickBooks Payments.</p>
      <h2>Security and retention</h2>
      <p>Access requires a staff login over HTTPS. QuickBooks access tokens are kept in our private database and can be revoked at any time by disconnecting QuickBooks. Data is kept while it is needed for our business and deleted on request.</p>
      <h2>Contact</h2>
      <p>Questions or requests: info@nextdaycleaning.com</p>
    </div>
  );
}
