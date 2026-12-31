import { laterOf, leadsSince } from "@/lib/leadReset";
import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { isGoogleRelay } from "@/lib/googleRequest";
import { badPhone } from "@/lib/emailLead";
import type { LeadStatus } from "@prisma/client";
import { LEAD_STATUSES, NOT_LEAD_STATUSES, NOT_RECURRING_CLIENT, isLeadStatus, statusLabel } from "@/lib/leadStatus";
import { StatusSelect } from "@/components/StatusSelect";
import { SourceSelect } from "@/components/SourceSelect";
import { AgentSelect } from "@/components/AgentSelect";
import { AgentFilter } from "@/components/AgentFilter";
import { LeadNotes } from "@/components/LeadNotes";
import { LeadField } from "@/components/LeadField";
import { parseRange } from "@/lib/dateRange";
import { label } from "@/lib/calendar";

export const dynamic = "force-dynamic";

const cell = {};

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string; agent?: string; days?: string; from?: string; to?: string; added?: string }> }) {
  const sp = await searchParams;
  // From the dashboard "New leads" card: only leads created in that period.
  const range = sp.days || sp.from || sp.to ? parseRange(sp) : null;
  const s = sp.status as LeadStatus | undefined;
  const status: LeadStatus | undefined = s && isLeadStatus(s) ? s : undefined;
  const agent = sp.agent ?? "";
  const agents = await prisma.agent.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const qs = (st?: string) => {
    const p = new URLSearchParams();
    if (st) p.set("status", st);
    if (agent) p.set("agent", agent);
    if (range) for (const [k, v] of new URLSearchParams(range.qs)) p.set(k, v);
    return p.size ? `/leads?${p}` : "/leads";
  };
  const reset = await leadsSince(); // "start Leads fresh": older leads are hidden
  const leads = await prisma.lead.findMany({
    where: {
      // Spam and existing customers are hidden unless their own filter is picked.
      status: status ?? { notIn: NOT_LEAD_STATUSES },
      ...NOT_RECURRING_CLIENT,
      ...(agent === "none" ? { agentId: null } : agent ? { agentId: agent } : {}),
      ...(range ? { createdAt: { gte: laterOf(range.since, reset), lt: range.until } } : reset ? { createdAt: { gte: reset } } : {}),
    },
    include: {
      agent: true,
      notes: { orderBy: { createdAt: "desc" } },
      recordings: { orderBy: { startedAt: "desc" }, take: 1, select: { id: true } },
      // Missed queue rings are not calls the customer had; count answered legs and outbound attempts.
      _count: {
        select: {
          calls: { where: { OR: [{ answered: true }, { direction: "outbound" }] } },
          messages: { where: { channel: "sms", status: { in: ["sent", "received", "test"] } } },
          recordings: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  // Just added by hand on /leads/new.
  const added = sp.added ? await prisma.lead.findUnique({ where: { id: sp.added }, select: { name: true, phone: true, email: true, status: true, recurringClient: true } }) : null;
  const addedName = added && (added.name ?? (added.phone ? formatPhone(added.phone) : added.email));
  const emailCounts = new Map(
    (await prisma.message.groupBy({
      by: ["leadId"],
      where: { channel: "email", leadId: { in: leads.map((l) => l.id) }, status: { in: ["sent", "received", "test"] } },
      _count: { _all: true },
    })).map((r) => [r.leadId, r._count._all]),
  );
  // No phone on the lead: show the invalid number the customer typed in the form, so it can be corrected.
  const typed = new Map<string, string>();
  const noPhone = leads.filter((l) => !l.phone).map((l) => l.id);
  if (noPhone.length) {
    const mails = await prisma.message.findMany({ where: { leadId: { in: noPhone }, channel: "email", direction: "in" }, select: { leadId: true, body: true }, orderBy: { createdAt: "asc" } });
    for (const m of mails) {
      const v = badPhone(m.body);
      if (v && m.leadId) typed.set(m.leadId, v);
    }
  }
  // Under their own filter existing customers are listed, but never counted as new leads.
  const existing = leads.filter((l) => l.status === "EXISTING_CUSTOMER").length;
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, maxWidth: 1100 }}>
        <h1>Leads</h1>
        <a href="/leads/new" className="btn-primary">＋ Add lead</a>
      </div>
      {added && (
        <p role="status" style={{ background: "#ecfdf3", border: "1px solid #abefc6", borderRadius: 8, padding: "10px 14px", maxWidth: 1100 }}>
          {added.status === "EXISTING_CUSTOMER"
            ? `Saved, but ${addedName} is already a customer in Launch27, so it is not counted as a new lead${added.recurringClient ? "" : ' (see the "Booked (existing)" filter)'}.`
            : `Lead added: ${addedName} (${statusLabel(added.status)}).`}
        </p>
      )}
      {reset && (
        <p className="muted-s">
          Leads since {reset.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. Older leads are hidden, not deleted; one who gets in touch again comes back here.
        </p>
      )}
      {range && (
        <p className="muted-s">
          New leads {range.days === 1 ? "today" : range.days ? `in the last ${range.days} days` : `from ${label(range.from!, { month: "short", day: "numeric" })} to ${label(range.to!, { month: "short", day: "numeric" })}`}: <strong>{leads.length - existing}</strong> · <a href={`/?${range.qs}`}>← Dashboard</a> · <a href="/leads">Show all leads</a>
        </p>
      )}
      <div style={{ marginBottom: 12 }}>
        <AgentFilter agents={agents} value={agent} />
      </div>
      <div className="pills">
        <a href={qs()} className={!status ? "active" : ""}>All</a>
        {LEAD_STATUSES.map((x) => (
          <a key={x.value} href={qs(x.value)} className={status === x.value ? "active" : ""}>{x.label}</a>
        ))}
      </div>
      <table>
        <thead>
          <tr>{["Created", "Name", "Phone", "Email", "Source", "Status", "Notes", "Quote", "Agent", "Calls", "Texts", "Emails", "Recordings"].map((h) => <th key={h} style={{ ...cell, textAlign: "left" }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <tr key={l.id}>
              <td style={{ whiteSpace: "nowrap" }}>{l.createdAt.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })}</td>
              <td style={cell}><LeadField key={`n${l.name}`} id={l.id} field="name" value={l.name} placeholder="Add name" bold /></td>
              <td style={{ whiteSpace: "nowrap" }}>{l.phone ? formatPhone(l.phone) : <LeadField key={`p${typed.get(l.id) ?? ""}`} id={l.id} field="phone" value={null} draft={typed.get(l.id)} placeholder="Add phone" />}</td>
              <td style={cell}>
                {isGoogleRelay(l.email) && <div className="muted-s" title={l.email!}>Google message</div>}
                <LeadField key={`e${l.email}`} id={l.id} field="email" value={isGoogleRelay(l.email) ? null : l.email} placeholder="Add email" />
              </td>
              <td style={cell}><SourceSelect key={l.source} id={l.id} source={l.source} /></td>
              <td style={cell}><StatusSelect key={l.status} id={l.id} status={l.status} /></td>
              <td style={cell}>
                <LeadNotes
                  id={l.id}
                  title={l.name ?? (l.phone ? formatPhone(l.phone) : l.email ?? "Lead")}
                  notes={l.notes.map((n) => ({
                    id: n.id,
                    body: n.body,
                    author: n.author,
                    at: n.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
                  }))}
                />
              </td>
              <td style={{ whiteSpace: "nowrap" }}>{l.quotedPrice ? <strong>${Number(l.quotedPrice)} </strong> : null}<a href={`/quotes/new?lead=${l.id}`} title="New quote">＋ Quote</a></td>
              <td style={cell}>
                <AgentSelect key={l.agentId ?? "none"} id={l.id} agentId={l.agentId} agents={l.agent && !agents.some((a) => a.id === l.agentId) ? [...agents, { id: l.agent.id, name: l.agent.name }] : agents} />
              </td>
              <td style={cell}>{l._count.calls}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                <a href={`/leads/${l.id}/texts`} className="text-link" title="Open text messages">💬 {l._count.messages || "Text"}</a>
              </td>
              <td style={{ whiteSpace: "nowrap" }}>
                <a href={`/leads/${l.id}/emails`} className="text-link" title="Open emails">✉️ {emailCounts.get(l.id) || "Email"}</a>
              </td>
              <td style={cell}>
                {l.recordings[0] ? (
                  <>
                    <audio controls preload="none" src={`/api/recordings/${l.recordings[0].id}`} style={{ height: 32, width: 170 }} />
                    {l._count.recordings > 1 && (
                      <a href={`/recordings?lead=${l.id}`} style={{ marginLeft: 8 }}>+{l._count.recordings - 1} more</a>
                    )}
                  </>
                ) : (
                  "–"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
