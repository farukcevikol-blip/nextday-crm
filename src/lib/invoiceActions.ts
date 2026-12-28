"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/currentUser";
import { dateToDay, label, minutesLabel } from "@/lib/calendar";
import { createAndSendInvoice, ensureQbCustomer, getInvoice, qbDisconnect, sendInvoiceAgain } from "@/lib/quickbooks";
import { customerForBooking } from "@/lib/invoiceHelpers";

const fail = (id: string, e: unknown) => redirect(`/bookings/${id}?invoiceError=${encodeURIComponent(String((e as Error)?.message ?? e).slice(0, 300))}`);

/** Booking page: create the QuickBooks invoice for this booking and email it with a Pay now link. */
export async function sendBookingInvoice(form: FormData) {
  const id = String(form.get("id") ?? "");
  const b = await prisma.booking.findUnique({ where: { id } });
  if (!b) redirect("/bookings");
  if (b.qbInvoiceId) redirect(`/bookings/${id}`);
  const amount = Number(form.get("amount") ?? b.amount ?? 0);
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!(amount > 0)) fail(id, "Enter an amount above $0");
  if (!email.includes("@")) fail(id, "Enter the customer's email");
  let invoice;
  try {
    const customer = await customerForBooking(b.id);
    if (!customer) throw new Error("This booking has no customer");
    if (!customer.email) await prisma.customer.update({ where: { id: customer.id }, data: { email } });
    const qbCustomerId = await ensureQbCustomer({ ...customer, email: customer.email ?? email });
    const day = b.serviceDate ? dateToDay(b.serviceDate) : undefined;
    const when = day ? `${label(day, { month: "short", day: "numeric", year: "numeric" })}${b.startMin != null ? ` ${minutesLabel(b.startMin)}` : ""}` : "";
    const where = [b.address, b.city, b.state].filter(Boolean).join(", ");
    const description = [`House cleaning${b.serviceType ? ` – ${b.serviceType}` : ""}${b.package ? ` (${b.package})` : ""}`, when, where].filter(Boolean).join(" · ");
    invoice = await createAndSendInvoice({ qbCustomerId, email, amount, description, txnDate: day });
  } catch (e) {
    fail(id, e);
  }
  await prisma.booking.update({
    where: { id },
    data: {
      qbInvoiceId: invoice!.id, qbInvoiceNumber: invoice!.number, qbInvoiceLink: invoice!.link,
      qbInvoiceTotal: invoice!.total, qbInvoiceBalance: invoice!.balance, qbInvoiceSentAt: new Date(), qbCheckedAt: new Date(),
      qbPaidAt: invoice!.balance <= 0 ? new Date() : null,
    },
  });
  revalidatePath(`/bookings/${id}`);
  redirect(`/bookings/${id}?invoice=sent`);
}

/** Booking page: ask QuickBooks whether the invoice was paid. */
export async function refreshBookingInvoice(form: FormData) {
  const id = String(form.get("id") ?? "");
  const b = await prisma.booking.findUnique({ where: { id } });
  if (!b?.qbInvoiceId) redirect(`/bookings/${id}`);
  try {
    await syncInvoice(id, b.qbInvoiceId, b.qbPaidAt);
  } catch (e) {
    fail(id, e);
  }
  revalidatePath(`/bookings/${id}`);
  redirect(`/bookings/${id}`);
}

export async function resendBookingInvoice(form: FormData) {
  const id = String(form.get("id") ?? "");
  const b = await prisma.booking.findUnique({ where: { id } });
  if (!b?.qbInvoiceId) redirect(`/bookings/${id}`);
  try {
    const customer = await customerForBooking(id);
    if (!customer?.email) throw new Error("Customer has no email");
    await sendInvoiceAgain(b.qbInvoiceId, customer.email);
  } catch (e) {
    fail(id, e);
  }
  await prisma.booking.update({ where: { id }, data: { qbInvoiceSentAt: new Date() } });
  redirect(`/bookings/${id}?invoice=resent`);
}

async function syncInvoice(id: string, qbInvoiceId: string, paidAt: Date | null) {
  const inv = await getInvoice(qbInvoiceId);
  await prisma.booking.update({
    where: { id },
    data: {
      qbInvoiceTotal: inv.total, qbInvoiceBalance: inv.balance, qbInvoiceLink: inv.link, qbInvoiceNumber: inv.number, qbCheckedAt: new Date(),
      qbPaidAt: inv.balance <= 0 ? paidAt ?? new Date() : null,
    },
  });
}

export async function disconnectQuickBooks() {
  await requireStaff();
  await qbDisconnect();
  revalidatePath("/settings/quickbooks");
  redirect("/settings/quickbooks");
}
