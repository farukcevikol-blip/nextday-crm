import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { parseLaunch27Event } from "@/lib/launch27";
import { ingestLaunch27Event } from "@/lib/ingest";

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
  const parsed = parseLaunch27Event(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  await ingestLaunch27Event(parsed.event);
  return NextResponse.json({ ok: true });
}
