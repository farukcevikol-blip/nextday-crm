import { KeepForm } from "@/components/KeepForm";
import { joinLinkOpen } from "@/lib/joinLink";
import { MIN_PASSWORD } from "@/lib/passwords";
import { joinAsAgent } from "@/lib/userActions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create your login · Next Day Cleaning CRM", robots: { index: false }, referrer: "no-referrer" as const };

/** Agents open the link an admin sent them and make their own login. */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const open = await joinLinkOpen(token);
  return (
    <div className="login-wrap">
      {open ? (
        <KeepForm action={joinAsAgent} className="card login-card">
          <img src="/logo.webp" alt="Nextday Cleaning" className="login-logo" />
          <h1>Create your login</h1>
          <input type="hidden" name="token" value={token} />
          <label>Your name<input name="name" autoComplete="name" required maxLength={60} autoFocus /></label>
          <label>Username<input name="username" autoComplete="username" autoCapitalize="none" required placeholder="no spaces" /></label>
          <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} placeholder={`at least ${MIN_PASSWORD} characters`} /></label>
          <button type="submit" className="btn">Create login</button>
          <p className="muted-s">Already have a login? <a href="/login">Sign in</a></p>
        </KeepForm>
      ) : (
        <div className="card login-card">
          <img src="/logo.webp" alt="Nextday Cleaning" className="login-logo" />
          <h1>This link no longer works</h1>
          <p>Ask your manager for a new one. Already have a login? <a href="/login">Sign in</a></p>
        </div>
      )}
    </div>
  );
}
