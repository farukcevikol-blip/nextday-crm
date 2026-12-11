import { safeNext } from "@/lib/session";

export const metadata = { title: "Sign in · Next Day Cleaning CRM" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  return (
    <div className="login-wrap">
      <form method="post" action="/api/login" className="card login-card">
        <img src="/logo.webp" alt="Nextday Cleaning" className="login-logo" />
        <h1>Sign in</h1>
        {sp.error && <p className="login-error">Wrong username or password.</p>}
        <input type="hidden" name="next" value={next} />
        <label>Username<input name="username" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button type="submit" className="btn">Sign in</button>
      </form>
    </div>
  );
}
