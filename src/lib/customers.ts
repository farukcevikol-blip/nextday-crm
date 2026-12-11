"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

export async function saveCustomer(form: FormData) {
  const id = str(form, "id");
  const data = {
    name: str(form, "name"),
    email: normalizeEmail(str(form, "email")),
    phone: normalizePhone(str(form, "phone")) ?? str(form, "phone"),
    address: str(form, "address"),
    city: str(form, "city"),
    state: str(form, "state"),
    zip: str(form, "zip"),
    notes: str(form, "notes"),
    active: id ? form.get("active") === "on" : true,
  };
  if (!data.name && !data.email && !data.phone) redirect(`/customers/${id ?? "new"}?msg=${encodeURIComponent("Enter a name, email or phone")}`);
  const c = id ? await prisma.customer.update({ where: { id }, data }) : await prisma.customer.create({ data });
  revalidatePath("/customers");
  redirect(`/customers/${c.id}`);
}
