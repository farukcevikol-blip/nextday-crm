import { prisma } from "./db";
import type { ParsedCall, ParsedRecording } from "./zoom";
import { mapSource, type Launch27Event } from "./launch27";

/** Find a lead by phone, then email; create it if missing. */
async function upsertLead(input: {
  phone: string | null;
  email: string | null;
  name?: string | null;
  source?: string | null;
  agentId?: string | null;
}) {
  const existing =
    (input.phone && (await prisma.lead.findUnique({ where: { phone: input.phone } }))) ||
    (input.email && (await prisma.lead.findUnique({ where: { email: input.email } }))) ||
    null;
  if (existing) {
    return prisma.lead.update({
      where: { id: existing.id },
      data: {
        name: existing.name ?? input.name ?? undefined,
        phone: existing.phone ?? input.phone ?? undefined,
        email: existing.email ?? input.email ?? undefined,
        agentId: existing.agentId ?? input.agentId ?? undefined,
      },
    });
  }
  return prisma.lead.create({
    data: {
      name: input.name ?? null,
      phone: input.phone,
      email: input.email,
      source: input.source ? mapSource(input.source) : "OTHER",
      agentId: input.agentId ?? null,
    },
  });
}

/**
 * Find the agent for a Zoom call: by saved extension id, else by name as Zoom shows it
 * (then remember the extension id so later calls match directly).
 */
async function findZoomAgent(call: Pick<ParsedCall, "agentExtId" | "agentName">) {
  if (call.agentExtId) {
    const byExt = await prisma.agent.findUnique({ where: { zoomExtId: call.agentExtId } });
    if (byExt) return byExt;
  }
  if (!call.agentName) return null;
  const byName = await prisma.agent.findFirst({
    where: { name: { equals: call.agentName, mode: "insensitive" } },
  });
  if (byName && call.agentExtId && byName.zoomExtId !== call.agentExtId) {
    return prisma.agent.update({ where: { id: byName.id }, data: { zoomExtId: call.agentExtId } });
  }
  return byName;
}

export async function logWebhookEvent(source: string, event: string | null, body: unknown) {
  await prisma.webhookEvent.create({ data: { source, event, body: body as object } });
}

export async function ingestZoomCall(call: ParsedCall) {
  const agent = await findZoomAgent(call);
  let lead = call.customerNumber
    ? await upsertLead({ phone: call.customerNumber, email: null })
    : null;
  // Only an answered (or outbound talked) leg assigns the lead to an agent.
  // A NEW lead's agent can still be corrected by a later answered leg.
  if (lead && agent && call.answered && (!lead.agentId || lead.status === "NEW")) {
    lead = await prisma.lead.update({ where: { id: lead.id }, data: { agentId: agent.id } });
  }
  return prisma.call.upsert({
    where: { zoomCallId: call.zoomCallId },
    update: {},
    create: {
      zoomCallId: call.zoomCallId,
      direction: call.direction,
      fromNumber: call.fromNumber,
      toNumber: call.toNumber,
      startedAt: call.startedAt,
      durationSec: call.durationSec,
      result: call.result,
      agentId: agent?.id ?? null,
      leadId: lead?.id ?? null,
    },
  });
}

export async function ingestZoomRecording(r: ParsedRecording) {
  const agent = await findZoomAgent({ agentExtId: r.ownerId, agentName: r.ownerName });
  const lead = r.customerNumber ? await upsertLead({ phone: r.customerNumber, email: null }) : null;
  return prisma.recording.upsert({
    where: { zoomRecordingId: r.zoomRecordingId },
    update: { downloadUrl: r.downloadUrl },
    create: {
      zoomRecordingId: r.zoomRecordingId,
      zoomCallId: r.zoomCallId,
      direction: r.direction,
      customerNumber: r.customerNumber,
      ownerName: r.ownerName,
      startedAt: r.startedAt,
      durationSec: r.durationSec,
      downloadUrl: r.downloadUrl,
      agentId: agent?.id ?? null,
      leadId: lead?.id ?? null,
    },
  });
}

export async function ingestLaunch27Event(e: Launch27Event) {
  const agent = e.created_by
    ? ((await prisma.agent.findUnique({ where: { launch27Name: e.created_by } })) ??
      (await prisma.agent.findFirst({ where: { name: { equals: e.created_by, mode: "insensitive" } } })))
    : null;
  const lead = await upsertLead({
    phone: e.customer_phone ?? null,
    email: e.customer_email ?? null,
    name: e.customer_name,
    source: e.source,
    agentId: agent?.id,
  });

  switch (e.event) {
    case "quote_created":
      // A quote without a booking starts the follow-up stage.
      if (lead.status === "NEW" || lead.status === "QUOTED") {
        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            status: "FOLLOW_UP",
            launch27QuoteId: e.id,
            quotedPrice: e.amount ?? undefined,
            serviceType: e.service ?? undefined,
          },
        });
      }
      return;
    case "booking_created":
      await prisma.booking.upsert({
        where: { launch27Id: e.id },
        update: {},
        create: {
          launch27Id: e.id,
          amount: e.amount ?? null,
          serviceDate: e.service_date ? new Date(e.service_date) : null,
          leadId: lead.id,
          agentId: agent?.id ?? null,
        },
      });
      // Booking stops the follow-up sequence (Phase 2 reads lead.status).
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "BOOKED", bookedAt: lead.bookedAt ?? new Date() },
      });
      return;
    case "booking_cancelled":
    case "booking_completed":
      await prisma.booking.updateMany({
        where: { launch27Id: e.id },
        data: { status: e.event === "booking_cancelled" ? "CANCELLED" : "COMPLETED" },
      });
      return;
  }
}
