"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";

/** Staff: this Launch27 booking only moved an existing visit to another day. */
export async function markReschedule(form: FormData) {
  const id = String(form.get("id") ?? "").trim();
  if (!id) return;
  await prisma.rescheduleMark.upsert({ where: { launch27Id: id }, update: {}, create: { launch27Id: id } });
  revalidatePath("/bookings/existing");
  revalidatePath("/");
}

export async function unmarkReschedule(form: FormData) {
  const id = String(form.get("id") ?? "").trim();
  if (!id) return;
  await prisma.rescheduleMark.deleteMany({ where: { launch27Id: id } });
  revalidatePath("/bookings/existing");
  revalidatePath("/");
}
