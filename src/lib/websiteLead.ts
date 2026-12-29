import { emailDate, type InboundEmail } from "./emailLead";

const str = (v: unknown): string | null => {
  if (typeof v === "string") return v.replace(/\s+/g, " ").trim().slice(0, 2000) || null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
};

/**
 * A lead sent by our own website (price form, AI chat) as JSON, in the field names the site
 * already sends to its other webhook. It becomes the same "Label: value" text a form email has,
 * so matching with calls, bookings and existing leads is the one used for lead emails.
 * `lead_id` (if the site sends one) keeps a repeated delivery from being added twice.
 */
export function websiteLeadToEmail(body: Record<string, unknown>, now = Date.now()): InboundEmail {
  const f = (...keys: string[]) => {
    for (const k of keys) {
      const v = str(body[k]);
      if (v) return v;
    }
    return null;
  };
  const name = f("name", "full_name") ?? ([f("first_name"), f("last_name")].filter(Boolean).join(" ") || null);
  const channel = f("source_service", "form") ?? "form";
  const lines: [string, string | null][] = [
    ["Name", name],
    ["Phone", f("phone")],
    ["Email", f("email")],
    ["Address", f("address")],
    ["Zip", f("zip", "zip_code")],
    ["Service", f("category_id_label", "service")],
    ["Size", f("service_id_label", "sqft")],
    ["Frequency", f("frequency")],
    ["Quoted price", f("quoted_price")],
    ["Preferred date", f("preferred_date")],
    ["Message", f("message", "notes")],
    // The site's own `source` ("google/cpc") already takes the ad click into account; utm_source is the fallback.
    ["Source", f("source", "utm_source") ?? (f("gclid") ? "google (ad click)" : null)],
    ["Campaign", f("utm_campaign")],
    ["Page", f("source_page", "page")],
  ];
  const id = f("lead_id", "id");
  return {
    from: "website@nextdaycleaning.com",
    fromName: "Website",
    replyTo: null,
    to: null,
    subject: `Website lead: ${channel}`.slice(0, 120),
    text: lines.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n"),
    messageId: id ? `web:${id}`.slice(0, 120) : null,
    receivedAt: emailDate(f("submitted_at"), now),
  };
}
