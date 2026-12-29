import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { ingestLeadEmail } from "@/lib/emailIngest";
import { logWebhookEvent } from "@/lib/ingest";
import { websiteLeadToEmail } from "@/lib/websiteLead";

function sameSecret(a: string | null, b: string) {
  if (!a) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Leads from our own website (price form and AI chat), sent by the site's server as JSON.
 * Secret: header x-webhook-secret = WEBSITE_WEBHOOK_SECRET (its own, so the site never holds
 * the Launch27 / email secret).
 */
export async function POST(req: Request) {
  const secret = process.env.WEBSITE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 500 });
  if (!sameSecret(req.headers.get("x-webhook-secret"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return NextResponse.json({ error: "JSON object expected" }, { status: 400 });

  const email = websiteLeadToEmail(raw);
  const result = await ingestLeadEmail(email);
  await logWebhookEvent("website", result.status, { subject: email.subject, result, keys: Object.keys(raw).slice(0, 40), text: email.text.slice(0, 4000) });
  return NextResponse.json(result);
}
