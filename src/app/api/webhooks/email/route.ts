import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { normalizeInboundEmail } from "@/lib/emailLead";
import { ingestLeadEmail } from "@/lib/emailIngest";
import { logWebhookEvent } from "@/lib/ingest";
import { verifyGoogleIdentity } from "@/lib/googleIdentity";

function sameSecret(a: string | null, b: string) {
  if (!a) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Lead emails forwarded from info@nextdaycleaning.com (Zapier "Email by Zapier" → Webhooks POST).
 * Secret: header x-webhook-secret (or ?secret=) = EMAIL_WEBHOOK_SECRET, falling back to the
 * Launch27 secret so no new Vercel setting is needed.
 */
export async function POST(req: Request) {
  const secret = process.env.EMAIL_WEBHOOK_SECRET || process.env.LAUNCH27_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 500 });
  const given = req.headers.get("x-webhook-secret") ?? new URL(req.url).searchParams.get("secret");
  // Google Apps Script in the info@ Gmail account signs in with a Google identity token instead of the secret.
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!sameSecret(given, secret) && !(bearer && (await verifyGoogleIdentity(bearer)))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const type = req.headers.get("content-type") ?? "";
  let raw: Record<string, unknown> = {};
  if (type.includes("json")) {
    raw = ((await req.json().catch(() => null)) as Record<string, unknown>) ?? {};
  } else {
    const form = await req.formData().catch(() => null);
    if (form) raw = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
  }
  const email = normalizeInboundEmail(raw);
  const result = await ingestLeadEmail(email);
  await logWebhookEvent("email", result.status, {
    from: email.from,
    fromName: email.fromName,
    subject: email.subject,
    result,
    keys: Object.keys(raw).slice(0, 40),
    text: email.text.slice(0, 4000),
  });
  return NextResponse.json(result);
}
