/**
 * WhatsApp Business Cloud API (Meta): the office assistant's own number.
 * Env: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET (checks webhook signatures),
 * WHATSAPP_VERIFY_TOKEN (any text, also typed into Meta when the webhook is set up).
 * Without the token and number id the assistant runs in "test" mode: replies are only logged.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const API_VERSION = process.env.WHATSAPP_API_VERSION ?? "v23.0";

export function whatsappConfigured() {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/** Meta signs each webhook: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). */
export function validMetaSignature(appSecret: string, rawBody: string, header: string): boolean {
  const expected = "sha256=" + createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type IncomingText = { from: string; id: string; text: string; name?: string };

/** Text messages in a webhook payload. Status updates (sent/delivered/read) and media are skipped. */
export function parseIncoming(payload: unknown): IncomingText[] {
  const out: IncomingText[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry ?? [];
  for (const entry of entries as { changes?: { value?: Record<string, unknown> }[] }[]) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const contacts = (value.contacts as { wa_id?: string; profile?: { name?: string } }[] | undefined) ?? [];
      for (const m of (value.messages as Record<string, unknown>[] | undefined) ?? []) {
        const text =
          m.type === "text" ? (m.text as { body?: string })?.body
          : m.type === "button" ? (m.button as { text?: string })?.text
          : m.type === "interactive" ? ((m.interactive as { button_reply?: { title?: string } })?.button_reply?.title)
          : undefined;
        if (typeof m.from !== "string" || typeof m.id !== "string" || !text) continue;
        const contact = contacts.find((c) => c.wa_id === m.from);
        out.push({ from: m.from, id: m.id, text: text.slice(0, 2000), name: contact?.profile?.name });
      }
    }
  }
  return out;
}

/** WhatsApp sends numbers without "+" (e.g. 17035550123). */
export function waToE164(waId: string): string {
  return "+" + waId.replace(/\D/g, "");
}

/** Free-form reply. Allowed because staff wrote to us first (24-hour customer service window). */
export async function sendWhatsAppText(to: string, body: string): Promise<{ status: "ok" | "failed" | "test"; id?: string; error?: string }> {
  if (!whatsappConfigured()) return { status: "test" };
  const res = await fetch(`https://graph.facebook.com/${API_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: to.replace(/^\+/, ""), type: "text", text: { body: body.slice(0, 4000) } }),
  });
  const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
  return res.ok ? { status: "ok", id: data.messages?.[0]?.id } : { status: "failed", error: data.error?.message ?? `HTTP ${res.status}` };
}
