import { z } from "zod";
import { normalizeEmail, normalizePhone } from "./phone";

/**
 * Our own JSON contract for the Zapier "Webhooks by Zapier" POST.
 * Each Launch27 trigger in Zapier (Quote Created, New Booking, Booking Cancelled,
 * Booking Completed) maps its fields onto this shape. See SETUP.md.
 */
export const Launch27EventSchema = z.object({
  event: z.enum(["quote_created", "booking_created", "booking_cancelled", "booking_completed", "booking_assigned"]),
  id: z.coerce.string().min(1),
  customer_name: z.coerce.string().optional().nullable(),
  customer_email: z.coerce.string().optional().nullable(),
  customer_phone: z.coerce.string().optional().nullable(),
  // Launch27 sends money as text like "$222.22" or "1,050.00".
  amount: z.preprocess(
    (v) => (typeof v === "string" ? (v.replace(/[^0-9.\-]/g, "") || null) : v),
    z.coerce.number().optional().nullable(),
  ),
  service: z.coerce.string().optional().nullable(),
  service_date: z.coerce.string().optional().nullable(),
  created_by: z.coerce.string().optional().nullable(), // agent name as Launch27 shows it
  source: z.coerce.string().optional().nullable(),
  // Launch27 is_new_customer: true = the customer's first booking. null = not sent.
  new_customer: z.boolean().optional().nullable(),
});

export type Launch27Event = z.infer<typeof Launch27EventSchema>;

/**
 * Zapier can also send Launch27's raw record (Data left empty) with the event name in the
 * URL (?event=quote_created). Map Launch27's own field names onto our contract.
 */
export function normalizeLaunch27Body(body: unknown, eventFromUrl: string | null): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of Object.entries((body ?? {}) as Record<string, unknown>)) {
    raw[k.trim().toLowerCase().replace(/[\s-]+/g, "_")] = v;
  }
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = raw[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") return v;
    }
    return undefined;
  };
  const first = pick("first_name");
  const last = pick("last_name");
  const fullName = first || last ? [first, last].filter(Boolean).join(" ") : undefined;
  return {
    event: pick("event") ?? eventFromUrl,
    id: pick("id", "booking_id", "quote_id"),
    customer_name: pick("customer_name", "name") ?? fullName,
    customer_email: pick("customer_email", "email"),
    customer_phone: pick("customer_phone", "phone"),
    amount: pick("amount", "total", "final_price", "price"),
    service: pick("service", "services", "service_category"),
    service_date: pick("service_date", "date"),
    created_by: pick("created_by"),
    source: pick("source", "referral_source", "how_did_you_hear_about_us"),
    new_customer: (() => {
      const v = String(pick("is_new_customer") ?? "").trim().toLowerCase();
      return v === "true" ? true : v === "false" ? false : null;
    })(),
  };
}

export function parseLaunch27Event(body: unknown) {
  const parsed = Launch27EventSchema.safeParse(body);
  if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };
  const e = parsed.data;
  return {
    ok: true as const,
    event: {
      ...e,
      customer_email: normalizeEmail(e.customer_email),
      customer_phone: normalizePhone(e.customer_phone),
      created_by: e.created_by?.trim() || null,
    },
  };
}

const SOURCES = ["GOOGLE", "REFERRAL", "EXISTING", "YELP", "ANGI"] as const;
export type Source = (typeof SOURCES)[number] | "OTHER";

/** Map free-text source ("Google Ads", "Angi's List", "referral") to our enum. */
export function mapSource(raw: string | null | undefined): Source {
  const s = (raw ?? "").toLowerCase();
  if (s.includes("google")) return "GOOGLE";
  if (s.includes("yelp")) return "YELP";
  if (s.includes("angi")) return "ANGI";
  if (s.includes("refer") || s.includes("friend")) return "REFERRAL";
  if (s.includes("existing") || s.includes("returning") || s.includes("repeat")) return "EXISTING";
  return "OTHER";
}
