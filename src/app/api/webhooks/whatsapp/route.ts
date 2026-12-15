import { prisma } from "@/lib/db";
import { parseIncoming, sendWhatsAppText, validMetaSignature, waToE164 } from "@/lib/whatsapp";
import { handleStaffMessage } from "@/lib/waBot";

export const dynamic = "force-dynamic";

/** Meta checks the webhook URL once when it is set up: echo hub.challenge if the verify token matches. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && sp.get("hub.mode") === "subscribe" && sp.get("hub.verify_token") === token) {
    return new Response(sp.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Messages sent to the assistant's WhatsApp number. Only staff on /settings/whatsapp get an answer. */
export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !validMetaSignature(secret, raw, req.headers.get("x-hub-signature-256") ?? "")) {
    return new Response("Forbidden", { status: 403 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  for (const m of parseIncoming(payload)) {
    const phone = waToE164(m.from);
    // Meta retries deliveries; the unique message id makes a retry a no-op.
    if (await prisma.whatsAppMessage.findUnique({ where: { waMessageId: m.id } })) continue;
    const staff = await prisma.whatsAppStaff.findFirst({ where: { phone, active: true } });
    await prisma.whatsAppMessage.create({ data: { phone, direction: "in", body: m.text, waMessageId: m.id, status: staff ? "ok" : "ignored" } });
    if (!staff) continue;
    let reply: string;
    try {
      reply = await handleStaffMessage(staff, m.text);
    } catch (e) {
      console.error("whatsapp assistant", e);
      reply = "Sorry, something went wrong. Please try again or use the CRM.";
    }
    const r = await sendWhatsAppText(phone, reply);
    await prisma.whatsAppMessage.create({ data: { phone, direction: "out", body: reply, waMessageId: r.id, status: r.status, error: r.error } });
  }
  return Response.json({ ok: true });
}
