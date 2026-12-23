import { COMPANY } from "@/lib/quoteTemplates";

export default async function PortalContact({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const tel = COMPANY.phone.replace(/[^\d+]/g, "");
  return (
    <div className="portal-page">
      <h1 className="portal-h1">Contact us</h1>
      <div className="portal-card">
        <a href={`tel:${tel}`} className="portal-contact">📞 <span><strong>Call or text</strong><br />{COMPANY.phone}</span></a>
        <a href="mailto:info@nextdaycleaning.com" className="portal-contact">✉️ <span><strong>Email</strong><br />info@nextdaycleaning.com</span></a>
        <a href={`/q/${token}/requests?new=1`} className="portal-contact">📝 <span><strong>Send a request</strong><br />We reply within one business day</span></a>
      </div>
    </div>
  );
}
