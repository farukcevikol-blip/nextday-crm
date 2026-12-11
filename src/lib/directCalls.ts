/**
 * Agents also answer and call for the other companies on the same Zoom account, and sometimes
 * call Next Day customers from their own direct number. Such a call is held here until its
 * recording is transcribed: if the agent says "Next Day" it becomes a normal CRM call
 * (scope ndc_direct, lead created if needed); otherwise it is dropped as another company's call.
 */
import { after } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import type { ParsedCall, ParsedRecording } from "./zoom";
import { mentionsNextDay, transcribeRecording } from "./transcribe";

const revive = <T extends { startedAt: Date | string }>(x: T): T => ({ ...x, startedAt: new Date(x.startedAt) });
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

function schedule(callId: string) {
  try {
    after(() => resolveDirectCall(callId));
  } catch {
    void resolveDirectCall(callId); // outside a request (tests, scripts)
  }
}

export async function holdDirectCall(call: ParsedCall, agentId: string, now = true) {
  const callId = call.callId ?? call.zoomCallId;
  const row = await prisma.zoomPending.findUnique({ where: { callId } });
  const legs = ((row?.calls ?? []) as unknown as ParsedCall[]).filter((l) => l.zoomCallId !== call.zoomCallId);
  await prisma.zoomPending.upsert({
    where: { callId },
    update: { calls: asJson([...legs, call]), agentId: row?.agentId ?? agentId },
    create: { callId, calls: asJson([call]), agentId },
  });
  if (now && (!row || row.status === "waiting")) schedule(callId);
}

export async function holdDirectRecording(r: ParsedRecording, now = true) {
  const callId = r.zoomCallId!;
  const row = await prisma.zoomPending.findUnique({ where: { callId } });
  if (row && row.status !== "waiting") {
    // Already decided: a matched call's recording is stored with it.
    if (row.status === "matched") await applyMatch(callId);
    return;
  }
  await prisma.zoomPending.upsert({ where: { callId }, update: { recording: asJson(r) }, create: { callId, recording: asJson(r) } });
  if (now) schedule(callId);
}

/** Store the held legs and recording as Next Day calls. */
async function applyMatch(callId: string) {
  const { ingestZoomCall, ingestZoomRecording } = await import("./ingest");
  const row = await prisma.zoomPending.findUnique({ where: { callId } });
  if (!row) return;
  for (const leg of row.calls as unknown as ParsedCall[]) await ingestZoomCall({ ...revive(leg), scope: "ndc_direct" });
  if (row.recording) await ingestZoomRecording(revive(row.recording as unknown as ParsedRecording));
}

/** Transcribe once both the call and its recording are here, then keep or drop the call. */
export async function resolveDirectCall(callId: string) {
  const row = await prisma.zoomPending.findUnique({ where: { callId } });
  if (!row || row.status !== "waiting" || !row.recording || (row.calls as unknown[]).length === 0) return;
  const rec = row.recording as unknown as ParsedRecording;
  try {
    const { text, source } = await transcribeRecording(rec.zoomRecordingId, rec.downloadUrl);
    if (!text) {
      await prisma.zoomPending.update({ where: { callId }, data: { error: "No transcript (turn on Zoom transcription or set OPENAI_API_KEY)" } });
      return;
    }
    const hit = mentionsNextDay(text);
    // The words are kept only for Next Day calls; other companies' conversations are not stored.
    await prisma.zoomPending.update({
      where: { callId },
      data: hit ? { status: "matched", snippet: `${hit} [${source}]`, error: null } : { status: "rejected", error: null },
    });
    if (hit) await applyMatch(callId);
  } catch (e) {
    await prisma.zoomPending.update({ where: { callId }, data: { error: String(e).slice(0, 300) } });
  }
}

/** After "Reprocess Zoom events" wiped the calls, put matched direct calls back. */
export async function reapplyMatchedDirectCalls() {
  const rows = await prisma.zoomPending.findMany({ where: { status: "matched" }, select: { callId: true } });
  for (const r of rows) await applyMatch(r.callId);
}

/** Retry held calls that have no transcript yet (e.g. after OPENAI_API_KEY was added). */
export async function retryDirectCalls(limit = 20) {
  const rows = (await prisma.zoomPending.findMany({ where: { status: "waiting" }, orderBy: { createdAt: "desc" }, take: 200 }))
    .filter((r) => r.recording !== null && (r.calls as unknown[]).length > 0)
    .slice(0, limit);
  for (const r of rows) await resolveDirectCall(r.callId);
  return rows.length;
}

/**
 * Look through stored Zoom webhooks (last `days`) for agents' direct-line calls, without touching
 * existing CRM calls or leads, then transcribe up to `limit` of them.
 */
export async function backfillDirectCalls(days = 7, limit = 15) {
  const { parseZoomCallEvent, parseZoomRecordingEvent, ZOOM_CALL_EVENTS, ZOOM_RECORDING_EVENTS } = await import("./zoom");
  const { findZoomAgent } = await import("./ingest");
  const events = await prisma.webhookEvent.findMany({
    where: { source: "zoom", createdAt: { gte: new Date(Date.now() - days * 864e5) } },
    orderBy: { createdAt: "asc" },
  });
  for (const e of events) {
    if (!e.event || !ZOOM_CALL_EVENTS.has(e.event)) continue;
    for (const c of parseZoomCallEvent(e.body as Record<string, unknown>)) {
      if (c.scope !== "other" || !c.answered || !c.customerNumber) continue;
      const agent = await findZoomAgent(c);
      if (agent) await holdDirectCall(c, agent.id, false);
    }
  }
  for (const e of events) {
    if (!e.event || !ZOOM_RECORDING_EVENTS.has(e.event)) continue;
    for (const r of parseZoomRecordingEvent(e.body as Record<string, unknown>)) {
      if (!r.zoomCallId || r.ownerType === "callQueue") continue;
      if (await prisma.call.count({ where: { callId: r.zoomCallId } })) continue;
      if (await prisma.zoomPending.count({ where: { callId: r.zoomCallId } })) await holdDirectRecording(r, false);
    }
  }
  return retryDirectCalls(limit);
}
