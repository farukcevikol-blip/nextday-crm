import type { Quote, Lead, Agent } from "@prisma/client";
import { APP_URL, quoteLink, type QuoteView } from "@/lib/quoteTemplates";
import { attachmentUrl } from "@/lib/attachments";

export function toView(
  q: Quote & { lead: Lead; agent: Agent | null; attachments?: { id: string; filename: string }[] },
): QuoteView {
  return {
    customerName: q.lead.name,
    service: q.service,
    frequency: q.frequency,
    bedrooms: q.bedrooms,
    bathrooms: q.bathrooms,
    serviceDate: q.serviceDate,
    price: Number(q.price),
    notes: q.notes,
    agentName: q.agent?.name ?? null,
    link: quoteLink(q.token),
    attachments: (q.attachments ?? []).map((a) => ({ name: a.filename, url: attachmentUrl(APP_URL, q.token, a.id) })),
  };
}

