import { unsubscribe } from "@/lib/promotionActions";
import { leadFromUnsubToken } from "@/lib/promotions";

export const metadata = { title: "Unsubscribe · Next Day Cleaning" };

export default async function Unsubscribe({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> }) {
  const { token } = await params;
  const { done } = await searchParams;
  const valid = !!leadFromUnsubToken(token);
  return (
    <div className="legal-wrap card" style={{ maxWidth: 480, textAlign: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.webp" alt="Next Day Cleaning" style={{ height: 48, marginBottom: 12 }} />
      {!valid ? (
        <p>This link is not valid. Email info@nextdaycleaning.com and we will take you off our list.</p>
      ) : done ? (
        <>
          <h1>You are unsubscribed</h1>
          <p>You will not get deal emails from Next Day Cleaning anymore. Messages about your own bookings still arrive.</p>
        </>
      ) : (
        <>
          <h1>Stop deal emails?</h1>
          <p>Click the button and we will stop sending you promotions.</p>
          <form action={unsubscribe}>
            <input type="hidden" name="token" value={token} />
            <button type="submit">Unsubscribe</button>
          </form>
        </>
      )}
    </div>
  );
}
