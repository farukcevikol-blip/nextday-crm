import { NextResponse } from "next/server";
import {
  parseZoomRingEvent,
  ZOOM_RING_EVENTS,
  parseZoomCallEvent,
  parseZoomRecordingEvent,
  verifyZoomSignature,
  zoomUrlValidation,
  ZOOM_CALL_EVENTS,
  ZOOM_RECORDING_EVENTS,
} from "@/lib/zoom";
import { ingestZoomCall, ingestZoomRecording, ingestZoomRing, logWebhookEvent } from "@/lib/ingest";
import { recordCallLegs, recordSms, ZOOM_SMS_EVENTS } from "@/lib/callReport";
import { parseZoomTextEvent, saveZoomText, ZOOM_TEXT_EVENTS } from "@/lib/zoomTexts";

export async function POST(req: Request) {
  const secret = process.env.ZOOM_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 500 });

  const rawBody = await req.text();
  let body: Record<string, any>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }

  // Zoom checks the endpoint once when the app is saved.
  if (body.event === "endpoint.url_validation") {
    return NextResponse.json(zoomUrlValidation(secret, String(body.payload?.plainToken ?? "")));
  }

  const ok = verifyZoomSignature({
    secret,
    rawBody,
    timestamp: req.headers.get("x-zm-request-timestamp"),
    signature: req.headers.get("x-zm-signature"),
  });
  if (!ok) return NextResponse.json({ error: "bad signature" }, { status: 401 });

  await logWebhookEvent("zoom", body.event ?? null, body);
  if (ZOOM_RECORDING_EVENTS.has(body.event)) {
    const recs = parseZoomRecordingEvent(body);
    let kept = 0;
    for (const r of recs) if (await ingestZoomRecording(r)) kept++;
    return NextResponse.json({ recordings: kept });
  }
  if (ZOOM_RING_EVENTS.has(body.event)) {
    const ring = parseZoomRingEvent(body);
    const lead = ring ? await ingestZoomRing(ring) : null;
    return NextResponse.json({ ring: true, lead: lead?.id ?? null });
  }
  if (ZOOM_TEXT_EVENTS.has(body.event)) {
    if (ZOOM_SMS_EVENTS.has(body.event)) await recordSms(body); // Reports page (sent texts per agent)
    // The lead's / customer's Texts page in the CRM (sent and received).
    const text = parseZoomTextEvent(body);
    const saved = text ? await saveZoomText(text) : false;
    return NextResponse.json({ sms: true, conversation: saved });
  }
  if (!ZOOM_CALL_EVENTS.has(body.event)) return NextResponse.json({ ignored: body.event });

  // Reports page: all companies' calls, kept apart from leads/KPIs (never throws).
  await recordCallLegs(body);

  const calls = parseZoomCallEvent(body);
  let kept = 0;
  for (const c of calls) if (await ingestZoomCall(c)) kept++;
  return NextResponse.json({ stored: kept, skipped: calls.length - kept });
}
