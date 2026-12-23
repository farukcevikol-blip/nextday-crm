import { sendReferral } from "@/lib/portal";

export default async function PortalRefer({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  return (
    <div className="portal-page">
      <h1 className="portal-h1">Refer a friend</h1>
      <p className="portal-sub">Know someone who needs a clean home? Tell us who they are and we will reach out to them.</p>
      {sp.sent && <div className="portal-ok">✅ Thank you for the referral! We will contact your friend soon.</div>}
      <form action={sendReferral} className="portal-card portal-form">
        <input type="hidden" name="token" value={token} />
        {sp.error && <p style={{ color: "var(--danger)" }}>Please enter your friend&apos;s name and a phone or email.</p>}
        <label>Friend&apos;s name <input name="name" required /></label>
        <label>Phone <input name="phone" inputMode="tel" placeholder="(703) 555-0123" /></label>
        <label>Email <input name="email" type="email" /></label>
        <label>Note (optional) <textarea name="details" rows={3} /></label>
        <button type="submit" className="portal-btn">Send referral</button>
      </form>
    </div>
  );
}
