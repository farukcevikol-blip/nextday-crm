"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import type { FormProblem } from "@/lib/formProblem";
import { normalizeEmail, normalizePhone } from "@/lib/phone";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

export async function saveCustomer(form: FormData): Promise<FormProblem | void> {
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
  if (!data.name && !data.email && !data.phone) return { error: "Enter a name, email or phone", field: "name" };
  const c = id ? await prisma.customer.update({ where: { id }, data }) : await prisma.customer.create({ data });
  revalidatePath("/customers");
  redirect(`/customers/${c.id}`);
}

export async function addCustomerTag(form: FormData) {
  const id = String(form.get("id") ?? "");
  const tag = str(form, "tag");
  const c = await prisma.customer.findUnique({ where: { id } });
  if (c && tag && !c.tags.includes(tag)) await prisma.customer.update({ where: { id }, data: { tags: [...c.tags, tag.slice(0, 80)] } });
  revalidatePath(`/customers/${id}`);
  redirect(`/customers/${id}`);
}

export async function removeCustomerTag(form: FormData) {
  const id = String(form.get("id") ?? "");
  const tag = String(form.get("tag") ?? "");
  const c = await prisma.customer.findUnique({ where: { id } });
  if (c) await prisma.customer.update({ where: { id }, data: { tags: c.tags.filter((t) => t !== tag) } });
  revalidatePath(`/customers/${id}`);
  redirect(`/customers/${id}`);
}

export async function saveCustomerNotes(form: FormData) {
  const id = String(form.get("id") ?? "");
  await prisma.customer.update({ where: { id }, data: { notes: str(form, "notes") } });
  revalidatePath(`/customers/${id}`);
  redirect(`/customers/${id}`);
}
