"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/currentUser";
import { sendEmailBatch, sendSms } from "@/lib/messaging";
import { smsAllowedNow } from "@/lib/quoteTemplates";
import { leadFromUnsubToken, promoEmail, promoSms, promotionAudience } from "@/lib/promotions";

const back = (msg: string, type = "email") => redirect(`/promotions?type=${encodeURIComponent(type)}&error=${encodeURIComponent(msg)}#send`);

/** Staff: send a deal to every non-recurring lead that may be contacted on the chosen channel(s). */
export async function sendPromotion(form: FormData) {
  await requireStaff();
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  const channel = String(form.get("channel") ?? "email");
  const subject = String(form.get("subject") ?? "").trim().slice(0, 200);
  const body = String(form.get("body") ?? "").trim().slice(0, 5000);
  const email = channel === "email" || channel === "both";
  const sms = channel === "sms" || channel === "both";
  if (!email && !sms) back("Pick email, text or both", channel);
  if (!name || !body) back("Write a name and a message", channel);
  if (email && !subject) back("Write an email subject", channel);
  if (sms && body.length > 480) back("A text can be at most 480 characters (about 3 SMS)", channel);
  if (form.get("confirm") !== "on") back("Tick the box to confirm the bulk send", channel);
  if (sms && !smsAllowedNow()) back("Texts can only go out between 8am and 8pm Eastern. Send it then, or pick email only.", channel);

  const audience = await promotionAudience();
  const emailTo = email ? audience.filter((l) => l.canEmail) : [];
  const smsTo = sms ? audience.filter((l) => l.canSms) : [];
  if (emailTo.length + smsTo.length === 0) back("Nobody in the list can get this (no email / no SMS consent)", channel);

  const promo = await prisma.promotion.create({ data: { name, channel, subject: email ? subject : null, body } });
  if (emailTo.length) {
    await sendEmailBatch(emailTo.map((l) => ({ leadId: l.id, to: l.email!, ...promoEmail(subject, body, l) })), promo.id);
  }
  // Texts go one by one through the usual checks (STOP, consent, quiet hours, 3 per 24h).
  for (let i = 0; i < smsTo.length; i += 5) {
    await Promise.all(smsTo.slice(i, i + 5).map((l) => sendSms({ leadId: l.id, to: l.phone!, body: promoSms(body, l.name), promotionId: promo.id })));
  }
  await prisma.promotion.update({ where: { id: promo.id }, data: { sentAt: new Date() } });
  revalidatePath("/promotions");
  redirect(`/promotions/${promo.id}`);
}

/** Public: the unsubscribe button in a promotion email. */
export async function unsubscribe(form: FormData) {
  const token = String(form.get("token") ?? "");
  const leadId = leadFromUnsubToken(token);
  if (leadId) await prisma.lead.updateMany({ where: { id: leadId }, data: { promoOptOut: true } });
  redirect(`/u/${token}?done=1`);
}
