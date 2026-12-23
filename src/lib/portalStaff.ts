"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";

/** Staff: mark a customer's portal request / referral as handled. */
export async function markRequestHandled(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (id) await prisma.portalRequest.update({ where: { id }, data: { handledAt: new Date() } });
  revalidatePath("/today");
}
