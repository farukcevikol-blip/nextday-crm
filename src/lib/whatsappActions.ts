"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { handleStaffMessage } from "@/lib/waBot";

const back = (q = "") => redirect(`/settings/whatsapp${q}`);

export async function addWhatsAppStaff(form: FormData) {
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const phone = normalizePhone(String(form.get("phone") ?? ""));
  if (!name || !phone) back(`?error=${encodeURIComponent("Enter a name and a valid phone number")}`);
  await prisma.whatsAppStaff.upsert({
    where: { phone: phone! },
    create: { name, phone: phone!, canCharge: form.get("canCharge") === "on" },
    update: { name, active: true, canCharge: form.get("canCharge") === "on" },
  });
  revalidatePath("/settings/whatsapp");
  back();
}

export async function toggleWhatsAppCharge(form: FormData) {
  const id = String(form.get("id") ?? "");
  const s = await prisma.whatsAppStaff.findUnique({ where: { id } });
  if (s) await prisma.whatsAppStaff.update({ where: { id }, data: { canCharge: !s.canCharge } });
  revalidatePath("/settings/whatsapp");
  back();
}

export async function removeWhatsAppStaff(form: FormData) {
  await prisma.whatsAppStaff.deleteMany({ where: { id: String(form.get("id") ?? "") } });
  revalidatePath("/settings/whatsapp");
  back();
}

/** Try a command from the CRM, as if sent on WhatsApp. "otw" really texts the customer once SMS is connected. */
export async function tryWhatsAppCommand(form: FormData) {
  const text = String(form.get("text") ?? "").trim().slice(0, 500);
  if (!text) back();
  const reply = await handleStaffMessage({ name: "CRM test", phone: "crm-test", canCharge: false } /* charging only from WhatsApp */, text);
  await prisma.whatsAppMessage.createMany({
    data: [
      { phone: "crm-test", direction: "in", body: text, status: "test" },
      { phone: "crm-test", direction: "out", body: reply, status: "test" },
    ],
  });
  revalidatePath("/settings/whatsapp");
  back(`?reply=${encodeURIComponent(reply)}`);
}
