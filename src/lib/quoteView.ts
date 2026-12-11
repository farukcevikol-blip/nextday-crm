import type { Quote, Lead, Agent } from "@prisma/client";
import { quoteLink, type QuoteView } from "@/lib/quoteTemplates";

export function toView(q: Quote & { lead: Lead; agent: Agent | null }): QuoteView {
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
  };
}

