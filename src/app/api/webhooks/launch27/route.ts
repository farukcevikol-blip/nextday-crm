import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { normalizeLaunch27Body, parseLaunch27Event } from "@/lib/launch27";
import { ingestLaunch27Event, logWebhookEvent } from "@/lib/ingest";
import { applyLaunch27Status, syncLaunch27Booking } from "@/lib/launch27Schedule";

function sameSecret(a: string | null, b: string) {
  if (!a) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(req: Request) {
  const secret = process.env.LAUNCH27_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 500 });
  if (!sameSecret(req.headers.get("x-webhook-secret"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const raw = await req.json().catch(() => null);
  const body = normalizeLaunch27Body(raw, new URL(req.url).searchParams.get("event"));
  await logWebhookEvent("launch27", (body.event as string) ?? null, raw ?? {});
  const parsed = parseLaunch27Event(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // Team (re)assigned in Launch27: only the scheduler changes.
  if (parsed.event.event === "booking_assigned") {
    const r = await syncLaunch27Booking(raw, { updateOnly: true });
    return NextResponse.json({ ok: true, result: r });
  }
  await ingestLaunch27Event(parsed.event);
  // Every booking made in Launch27 goes on the CRM scheduler (existing customers too).
  if (parsed.event.event === "booking_created") await syncLaunch27Booking(raw);
  else if (parsed.event.event !== "quote_created") await applyLaunch27Status(parsed.event.event, parsed.event.id);
  return NextResponse.json({ ok: true });
}
