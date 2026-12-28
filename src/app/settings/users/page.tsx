import { prisma } from "@/lib/db";
import { currentUser } from "@/lib/currentUser";
import { MIN_PASSWORD } from "@/lib/passwords";
import { CopyLink } from "@/components/CopyLink";
import { joinLink } from "@/lib/joinLink";
import { APP_URL } from "@/lib/quoteTemplates";
import { closeJoinLink, createJoinLink, createUser, resetUserPassword, setUserActive, setUserRole } from "@/lib/userActions";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) => (d ? d.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) : "never");

const ROLE_OPTIONS = <><option value="AGENT">Agent</option><option value="STAFF">Staff</option><option value="ADMIN">Admin</option></>;

/** Admins add people, choose Agent, Staff or Admin, change passwords and turn logins off. */
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentUser();
  const users = await prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  const link = await joinLink();
  const fails = await prisma.webhookEvent.findMany({ where: { source: "login", createdAt: { gte: new Date(Date.now() - 7 * 864e5) } }, orderBy: { createdAt: "desc" }, take: 15 });
  const REASON: Record<string, string> = { unknown_user: "No such username", wrong_password: "Wrong password", login_off: "Login is turned off" };
  return (
    <>
      <h1>Users</h1>
      <p className="muted-s">
        Everyone signs in with their own username and password. <strong>Agent</strong> sees only Dashboard, Today, Leads, Customers, Bookings, Quotes and Scheduler.
        <strong> Staff</strong> also sees Promotions, Reports and QuickBooks. <strong>Admin</strong> sees everything, including this page and the Event log. Turning a login off signs that person out right away.
      </p>
      {sp.ok && <p style={{ color: "var(--brand-dark)", fontWeight: 600 }}>✓ {sp.ok}</p>}
      {sp.error && <p style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ {sp.error}</p>}

      <div className="card" style={{ maxWidth: 900 }}>
        <h2 style={{ marginTop: 0, fontSize: 17 }}>Sign-up link for agents</h2>
        <p className="muted-s">Send this link to your agents. Each one picks their own username and password and gets <strong>Agent</strong> access.</p>
        {link ? (
          <>
            <CopyLink url={`${APP_URL}/join/${link.token}`} />
            <p className="muted-s">
              Works until {fmt(link.expiresAt)}. Anyone who has the link can make an agent login, so send it only to your agents and turn it off when everyone has joined.
            </p>
            <form action={closeJoinLink}><button type="submit" className="link-btn">Turn off link</button></form>
          </>
        ) : (
          <form action={createJoinLink}><button type="submit" className="btn">Create link</button></form>
        )}
      </div>

      <div className="card" style={{ maxWidth: 900 }}>
        <h2 style={{ marginTop: 0, fontSize: 17 }}>Add a person yourself</h2>
        <form action={createUser} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label>Name<input name="name" required placeholder="Jane Smith" /></label>
          <label>Username<input name="username" required placeholder="jane" autoComplete="off" data-1p-ignore data-lpignore="true" /></label>
          <label>Password<input name="password" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" placeholder={`at least ${MIN_PASSWORD} characters`} /></label>
          <label>Access
            <select name="role" defaultValue="AGENT">{ROLE_OPTIONS}</select>
          </label>
          <button type="submit" className="btn">Add</button>
        </form>
      </div>

      <table>
        <thead><tr><th>Name</th><th>Username</th><th>Access</th><th>Last sign in</th><th>New password</th><th></th></tr></thead>
        <tbody>
          <tr>
            <td>Owner</td><td>{process.env.ADMIN_USER}</td><td>Admin</td><td>–</td>
            <td colSpan={2} className="muted-s">Main login from Vercel (ADMIN_USER / ADMIN_PASSWORD). Always works.</td>
          </tr>
          {users.map((u) => (
            <tr key={u.id} style={u.active ? undefined : { opacity: 0.55 }}>
              <td>{u.name}{u.id === me?.id ? " (you)" : ""}</td>
              <td>{u.username}</td>
              <td>
                <form action={setUserRole}>
                  <input type="hidden" name="id" value={u.id} />
                  <select key={u.role} name="role" defaultValue={u.role}>{ROLE_OPTIONS}</select>
                  <button type="submit" className="link-btn" style={{ marginLeft: 6 }}>Save</button>
                </form>
              </td>
              <td style={{ whiteSpace: "nowrap" }}>
                {fmt(u.lastLoginAt)}
                {u.lastFailedAt && (!u.lastLoginAt || u.lastFailedAt > u.lastLoginAt) && <div className="muted-s" style={{ color: "var(--danger)" }}>Wrong password {fmt(u.lastFailedAt)}</div>}
              </td>
              <td>
                <form action={resetUserPassword} style={{ display: "flex", gap: 6 }}>
                  <input type="hidden" name="id" value={u.id} />
                  <input name="password" type="password" minLength={MIN_PASSWORD} required autoComplete="new-password" placeholder="new password" style={{ width: 150 }} />
                  <button type="submit" className="link-btn">Change</button>
                </form>
              </td>
              <td>
                <form action={setUserActive}>
                  <input type="hidden" name="id" value={u.id} />
                  <input type="hidden" name="active" value={u.active ? "0" : "1"} />
                  <button type="submit" className="link-btn">{u.active ? "Turn off login" : "Turn on login"}</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {fails.length > 0 && (
        <>
          <h2 style={{ fontSize: 17, marginTop: 28 }}>Failed sign-ins (last 7 days)</h2>
          <table>
            <thead><tr><th>When</th><th>Typed username</th><th>Why</th></tr></thead>
            <tbody>
              {fails.map((f) => (
                <tr key={f.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmt(f.createdAt)}</td>
                  <td>{String((f.body as Record<string, unknown>)?.username ?? "")}</td>
                  <td>{REASON[f.event ?? ""] ?? f.event}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
