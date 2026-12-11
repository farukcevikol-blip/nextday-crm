"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { isLeadStatus } from "@/lib/leadStatus";

export async function setLeadStatus(form: FormData) {
  const id = String(form.get("id") ?? "");
  const status = String(form.get("status") ?? "");
  if (!id || !isLeadStatus(status)) return;
  const lead = await prisma.lead.findUnique({ where: { id } });
  if (!lead || lead.status === status) return;
  await prisma.lead.update({
    where: { id },
    data: { status, bookedAt: status === "BOOKED" ? (lead.bookedAt ?? new Date()) : undefined },
  });
  revalidatePath("/leads");
  revalidatePath("/");
}
