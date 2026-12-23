import { reviveLead } from "./leadReset";
import { checkLeadSoon } from "./existingLeads";
import { prisma } from "./db";
import { requestRating } from "./ratingRequest";
import { normalizeName } from "./phone";
import type { ParsedCall, ParsedRecording, ParsedRing } from "./zoom";
import { mapSource, type Launch27Event } from "./launch27";
import { scrubPayload } from "./scrub";
import { linkLaunch27Booking } from "./leadBookings";
import { holdDirectCall, holdDirectRecording, reapplyMatchedDirectCalls } from "./directCalls";

/** Find a lead by phone, then email; create it if missing. */
async function upsertLead(input: {
  phone: string | null;
  email: string | null;
  name?: string | null;
  source?: string | null;
  agentId?: string | null;
  at?: Date; // the moment they got in touch: a new lead's date, and brings back a hidden lead
}) {
  const existing =
    (input.phone && (await prisma.lead.findUnique({ where: { phone: input.phone } }))) ||
    (input.email && (await prisma.lead.findUnique({ where: { email: input.email } }))) ||
    null;
  if (existing) {
    if (input.at) await reviveLead(existing.id, input.at);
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
  const lead = await prisma.lead.create({
    data: {
      name: input.name ?? null,
      phone: input.phone,
      email: input.email,
      source: input.source ? mapSource(input.source) : "OTHER",
      agentId: input.agentId ?? null,
      ...(input.at ? { createdAt: input.at } : {}),
    },
  });
  // Already a Launch27 customer? Then not a new lead (checked right after the webhook answers).
  checkLeadSoon(lead.id);
  return lead;
}

/** Find an active-or-not agent whose name matches, ignoring case, accents and Turkish letters. */
export async function findAgentByName(name: string) {
  const key = normalizeName(name);
  const agents = await prisma.agent.findMany();
  return agents.find((a) => normalizeName(a.name) === key) ?? null;
}

/**
 * Find the agent for a Zoom call: by saved Zoom user id, else by name as Zoom shows it
 * (then remember the id so later calls match directly).
 */
export async function findZoomAgent(call: Pick<ParsedCall, "agentExtId" | "agentName">) {
  if (call.agentExtId) {
    const byExt = await prisma.agent.findUnique({ where: { zoomExtId: call.agentExtId } });
    if (byExt) return byExt;
  }
  if (!call.agentName) return null;
  const byName = await findAgentByName(call.agentName);
  if (byName && call.agentExtId && byName.zoomExtId !== call.agentExtId) {
    try {
      return await prisma.agent.update({ where: { id: byName.id }, data: { zoomExtId: call.agentExtId } });
    } catch {
      return byName; // id already saved on another agent; keep the name match
    }
  }
  return byName;
}

export async function logWebhookEvent(source: string, event: string | null, body: unknown) {
  await prisma.webhookEvent.create({ data: { source, event, body: scrubPayload(body) as object } });
}

/**
 * A NextDay New call is ringing (or was just picked up): make the lead now, so the agent can
 * open it and type the name / email during the call. The call itself is saved when it ends.
 */
export async function ingestZoomRing(r: ParsedRing) {
  if (!r.ndcNew || !r.callerNumber) return null;
  let lead = await upsertLead({ phone: r.callerNumber, email: null, at: new Date() });
  if (r.event === "answered") {
    const agent = await findZoomAgent(r);
    if (agent && (!lead.agentId || lead.status === "NEW")) lead = await prisma.lead.update({ where: { id: lead.id }, data: { agentId: agent.id } });
  }
  return lead;
}

export async function ingestZoomCall(call: ParsedCall) {
  // Only Next Day Cleaning new-customer calls belong here (see callScope). An agent's call on
  // another line (e.g. their own direct number) waits for its recording's transcript.
  if (call.scope === "other") {
    if (call.answered && call.customerNumber) {
      const agent = await findZoomAgent(call);
      if (agent) await holdDirectCall(call, agent.id);
    }
    return null;
  }
  // Outbound calls only count for leads that came in through the new-customer line,
  // so calls to existing customers never create leads.
  let lead = call.customerNumber ? await prisma.lead.findUnique({ where: { phone: call.customerNumber } }) : null;
  if (call.scope === "ndc_outbound" && !lead) return null;
  // The customer called (again): a lead hidden by "start Leads fresh" comes back.
  if (lead && call.direction === "inbound" && (await reviveLead(lead.id, call.startedAt))) lead = await prisma.lead.findUnique({ where: { id: lead.id } });
  if (!lead && call.customerNumber) lead = await upsertLead({ phone: call.customerNumber, email: null, at: call.startedAt });
  const agent = await findZoomAgent(call);
  // Only an answered (or outbound talked) leg assigns the lead to an agent.
  // A NEW lead's agent can still be corrected by a later answered leg.
  // An outbound attempt (even unanswered) gives an unassigned lead to the agent who dialed.
  const assigns = call.answered || (call.direction === "outbound" && !lead?.agentId);
  if (lead && agent && assigns && (!lead.agentId || lead.status === "NEW")) {
    lead = await prisma.lead.update({ where: { id: lead.id }, data: { agentId: agent.id } });
  }
  // Booked in Launch27 during the call (before this lead existed)?
  if (lead && lead.status !== "BOOKED" && lead.status !== "RECURRING") {
    try {
      if (await linkLaunch27Booking(lead.id)) lead = await prisma.lead.findUnique({ where: { id: lead.id } });
    } catch {
      // never lose the call because of this
    }
  }
  const data = {
    callId: call.callId,
    answered: call.answered,
    durationSec: call.durationSec,
    result: call.result,
    agentId: agent?.id ?? null,
    leadId: lead?.id ?? null,
  };
  return prisma.call.upsert({
    where: { zoomCallId: call.zoomCallId },
    update: data,
    create: {
      ...data,
      zoomCallId: call.zoomCallId,
      direction: call.direction,
      fromNumber: call.fromNumber,
      toNumber: call.toNumber,
      startedAt: call.startedAt,
    },
  });
}

export async function ingestZoomRecording(r: ParsedRecording) {
  // Keep only recordings of calls we stored (i.e. Next Day new-customer calls).
  const legs = r.zoomCallId ? await prisma.call.findMany({ where: { callId: r.zoomCallId } }) : [];
  if (legs.length === 0) {
    // Maybe an agent's direct-line call waiting for its transcript.
    if (r.zoomCallId && r.ownerType !== "callQueue") await holdDirectRecording(r);
    return null;
  }
  // A recording owned by a user belongs to that user; a call-queue recording belongs
  // to whoever answered that call (the answered leg with the same Zoom call_id).
  let agent =
    r.ownerType === "callQueue" ? null : await findZoomAgent({ agentExtId: r.ownerId, agentName: r.ownerName });
  if (!agent && r.zoomCallId) {
    const leg = await prisma.call.findFirst({
      where: { callId: r.zoomCallId, answered: true, agentId: { not: null } },
      include: { agent: true },
    });
    agent = leg?.agent ?? null;
  }
  const leadId = legs.find((l) => l.leadId)?.leadId ?? null;
  return prisma.recording.upsert({
    where: { zoomRecordingId: r.zoomRecordingId },
    update: { downloadUrl: r.downloadUrl, agentId: agent?.id ?? undefined },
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
      leadId,
    },
  });
}

/** `madeAt`: when the booking was made in Launch27, if known. */
export async function ingestLaunch27Event(e: Launch27Event, madeAt?: Date) {
  const agent = e.created_by
    ? ((await prisma.agent.findUnique({ where: { launch27Name: e.created_by } })) ??
      (await findAgentByName(e.created_by)))
    : null;
  // Only new customers belong in the CRM. A quote starts a new prospect; bookings,
  // cancellations and completions only update leads we already track, so bookings of
  // existing customers never create leads.
  const known =
    (e.customer_phone && (await prisma.lead.findUnique({ where: { phone: e.customer_phone } }))) ||
    (e.customer_email && (await prisma.lead.findUnique({ where: { email: e.customer_email } }))) ||
    null;
  if (!known && e.event !== "quote_created") return null;
  const lead = await upsertLead({
    phone: e.customer_phone ?? null,
    email: e.customer_email ?? null,
    name: e.customer_name,
    source: e.source,
    agentId: agent?.id,
    at: e.event === "quote_created" ? new Date() : undefined,
  });
  if (known && e.source && known.source === "OTHER") {
    await prisma.lead.update({ where: { id: lead.id }, data: { source: mapSource(e.source) } });
  }

  switch (e.event) {
    case "quote_created":
      // A quote marks the lead as quoted; follow-up stages are set by agents / the sequence.
      if (lead.status === "NEW" || lead.status === "QUOTED") {
        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            status: "QUOTED",
            launch27QuoteId: e.id,
            quotedPrice: e.amount ?? undefined,
            serviceType: e.service ?? undefined,
          },
        });
      }
      return;
    case "booking_created": {
      // The agent may already have booked this customer in the CRM ("Convert to booking"):
      // link that booking to Launch27 instead of counting the same booking twice.
      const exists = await prisma.booking.findUnique({ where: { launch27Id: e.id } });
      // Date change: Launch27 cancels the old booking and creates a new one. Move the old
      // booking (keeps its original booked date, so it is not counted again) instead.
      if (!exists) {
        const moved = await prisma.booking.findFirst({
          where: { leadId: lead.id, status: "CANCELLED", cancelledAt: { gte: new Date(Date.now() - 72 * 36e5) } },
          orderBy: { cancelledAt: "desc" },
        });
        if (moved) {
          await prisma.booking.update({
            where: { id: moved.id },
            data: { launch27Id: e.id, status: "ACTIVE", cancelledAt: null, amount: e.amount ?? moved.amount, serviceDate: e.service_date ? new Date(e.service_date) : moved.serviceDate },
          });
          return;
        }
      }
      const crmBooking = exists
        ? null
        : await prisma.booking.findFirst({
            where: { leadId: lead.id, launch27Id: null, status: "ACTIVE", createdAt: { gte: new Date(Date.now() - 30 * 864e5) } },
            orderBy: { createdAt: "desc" },
          });
      if (crmBooking) {
        await prisma.booking.update({
          where: { id: crmBooking.id },
          data: { launch27Id: e.id, amount: e.amount ?? crmBooking.amount },
        });
      } else if (e.new_customer === false) {
        // An existing Launch27 customer booking again (e.g. a recurring customer who also
        // called the new-customer line): not a new booking for the lead. The scheduler still
        // gets it from syncLaunch27Booking.
        return;
      } else await prisma.booking.upsert({
        where: { launch27Id: e.id },
        update: {},
        create: {
          launch27Id: e.id,
          amount: e.amount ?? null,
          serviceDate: e.service_date ? new Date(e.service_date) : null,
          leadId: lead.id,
          // Launch27 "created by" is often the office login, not the agent: fall back to the
          // agent who handled the lead (answered the call / sent the quote).
          agentId: agent?.id ?? lead.agentId ?? known?.agentId ?? null,
        },
      });
      // A lead hidden by "start Leads fresh" who books now is a new lead that booked.
      await reviveLead(lead.id, madeAt);
      // Booking stops the follow-up sequence (Phase 2 reads lead.status).
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "BOOKED", bookedAt: lead.bookedAt ?? new Date() },
      });
      return;
    }
    case "booking_cancelled": {
      // Date change the other way round (new booking arrived first): fold the new booking
      // into the old one so the customer is not counted as booking twice.
      const old = await prisma.booking.findUnique({ where: { launch27Id: e.id } });
      const fresh = old?.leadId
        ? await prisma.booking.findFirst({
            where: { leadId: old.leadId, id: { not: old.id }, status: "ACTIVE", launch27Id: { not: null }, quoteId: null, createdAt: { gte: new Date(Date.now() - 36e5) } },
            orderBy: { createdAt: "desc" },
          })
        : null;
      if (old && fresh && old.createdAt < fresh.createdAt) {
        // Keep anything that points at the new booking (e.g. messages) on the old one.
        await prisma.message.updateMany({ where: { bookingId: fresh.id }, data: { bookingId: old.id } });
        await prisma.booking.delete({ where: { id: fresh.id } });
        await prisma.booking.update({
          where: { id: old.id },
          data: { launch27Id: fresh.launch27Id, amount: fresh.amount ?? old.amount, serviceDate: fresh.serviceDate ?? old.serviceDate },
        });
        return;
      }
      await prisma.booking.updateMany({ where: { launch27Id: e.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      return;
    }
    case "booking_completed": {
      await prisma.booking.updateMany({
        where: { launch27Id: e.id },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      const b = await prisma.booking.findUnique({ where: { launch27Id: e.id } });
      // Existing customers' bookings (put on the scheduler from Launch27) get Launch27's own feedback email.
      if (b && b.createdBy !== "launch27") await requestRating(b.id); // "How was your cleaning?" email
      return;
    }
  }
}

/**
 * Re-run every stored Zoom webhook through the current parser, oldest first
 * (calls before recordings), to fix data stored by an older version.
 */
export async function reprocessZoomEvents() {
  const { parseZoomCallEvent, parseZoomRecordingEvent, ZOOM_CALL_EVENTS, ZOOM_RECORDING_EVENTS } = await import("./zoom");
  const events = await prisma.webhookEvent.findMany({ where: { source: "zoom" }, orderBy: { createdAt: "asc" } });
  // Rebuild everything Zoom created: calls, recordings, and leads that Launch27 never touched.
  await prisma.recording.deleteMany({});
  await prisma.call.deleteMany({});
  await prisma.lead.deleteMany({ where: { status: "NEW", launch27QuoteId: null, bookings: { none: {} } } });
  let calls = 0;
  let recordings = 0;
  for (const e of events) {
    if (e.event && ZOOM_CALL_EVENTS.has(e.event)) {
      for (const c of parseZoomCallEvent(e.body as Record<string, unknown>)) {
        await ingestZoomCall(c);
        calls++;
      }
    }
  }
  for (const e of events) {
    if (e.event && ZOOM_RECORDING_EVENTS.has(e.event)) {
      for (const r of parseZoomRecordingEvent(e.body as Record<string, unknown>)) {
        await ingestZoomRecording(r);
        recordings++;
      }
    }
  }
  await reapplyMatchedDirectCalls();
  return { calls, recordings };
}
