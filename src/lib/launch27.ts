import { z } from "zod";
import { normalizeEmail, normalizePhone } from "./phone";

/**
 * Our own JSON contract for the Zapier "Webhooks by Zapier" POST.
 * Each Launch27 trigger in Zapier (Quote Created, New Booking, Booking Cancelled,
 * Booking Completed) maps its fields onto this shape. See SETUP.md.
 */
export const Launch27EventSchema = z.object({
  event: z.enum(["quote_created", "booking_created", "booking_cancelled", "booking_completed"]),
  id: z.coerce.string().min(1),
  customer_name: z.string().optional().nullable(),
  customer_email: z.string().optional().nullable(),
  customer_phone: z.string().optional().nullable(),
  // Launch27 sends money as text like "$222.22" or "1,050.00".
  amount: z.preprocess(
    (v) => (typeof v === "string" ? (v.replace(/[^0-9.\-]/g, "") || null) : v),
    z.coerce.number().optional().nullable(),
  ),
  service: z.string().optional().nullable(),
  service_date: z.string().optional().nullable(),
  created_by: z.string().optional().nullable(), // agent name as Launch27 shows it
  source: z.string().optional().nullable(),
});

export type Launch27Event = z.infer<typeof Launch27EventSchema>;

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

const SOURCES = ["GOOGLE", "REFERRAL", "YELP", "ANGI"] as const;
export type Source = (typeof SOURCES)[number] | "OTHER";

/** Map free-text source ("Google Ads", "Angi's List", "referral") to our enum. */
export function mapSource(raw: string | null | undefined): Source {
  const s = (raw ?? "").toLowerCase();
  if (s.includes("google")) return "GOOGLE";
  if (s.includes("yelp")) return "YELP";
  if (s.includes("angi")) return "ANGI";
  if (s.includes("refer") || s.includes("friend")) return "REFERRAL";
  return "OTHER";
}
