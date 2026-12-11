"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";

/** Public: the customer submitted stars (and maybe a comment) on /r/<token>. */
export async function submitRating(form: FormData) {
  const token = String(form.get("token") ?? "");
  const rating = Math.round(Number(form.get("rating")));
  const comment = String(form.get("comment") ?? "").trim().slice(0, 2000) || null;
  const b = await prisma.booking.findUnique({ where: { ratingToken: token } });
  if (!b) redirect("/r/invalid");
  if (!(rating >= 1 && rating <= 5)) redirect(`/r/${token}?error=1`);
  await prisma.booking.update({ where: { id: b.id }, data: { rating, ratingComment: comment, ratedAt: new Date() } });
  revalidatePath("/teams/performance");
  redirect(`/r/${token}?done=1`);
}
