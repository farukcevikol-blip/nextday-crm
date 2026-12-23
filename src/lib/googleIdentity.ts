/** Accounts whose Google Apps Script may send lead emails (Bearer = ScriptApp.getIdentityToken()). */
export function allowedScriptAccounts(): string[] {
  return (process.env.EMAIL_SCRIPT_ACCOUNTS ?? "info@nextdaycleaning.com")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Pure check of Google's tokeninfo answer. */
export function identityOk(info: Record<string, unknown> | null, allowed: string[], nowSec = Date.now() / 1000): boolean {
  if (!info) return false;
  const email = String(info.email ?? "").toLowerCase();
  const verified = info.email_verified === true || info.email_verified === "true";
  const iss = String(info.iss ?? "");
  const exp = Number(info.exp ?? 0);
  return verified && allowed.includes(email) && /^(https:\/\/)?accounts\.google\.com$/.test(iss) && exp > nowSec;
}

/** Google OpenID token from an Apps Script → is it one of the allowed accounts? Google checks the signature. */
export async function verifyGoogleIdentity(token: string): Promise<boolean> {
  if (!token || token.length > 4096) return false;
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return false;
    return identityOk((await res.json()) as Record<string, unknown>, allowedScriptAccounts());
  } catch {
    return false;
  }
}
