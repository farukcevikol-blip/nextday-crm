import { NextResponse } from "next/server";
import {
  parseZoomCallEvent,
  parseZoomRecordingEvent,
  verifyZoomSignature,
  zoomUrlValidation,
  ZOOM_CALL_EVENTS,
  ZOOM_RECORDING_EVENTS,
} from "@/lib/zoom";
import { ingestZoomCall, ingestZoomRecording, logWebhookEvent } from "@/lib/ingest";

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
    for (const r of recs) await ingestZoomRecording(r);
    return NextResponse.json({ recordings: recs.length });
  }
  if (!ZOOM_CALL_EVENTS.has(body.event)) return NextResponse.json({ ignored: body.event });

  const calls = parseZoomCallEvent(body);
  for (const c of calls) await ingestZoomCall(c);
  return NextResponse.json({ stored: calls.length });
}
