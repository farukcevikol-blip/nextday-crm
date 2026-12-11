import { prisma } from "@/lib/db";
import { ensureCustomer } from "@/lib/customerLink";

/** The CRM customer behind a booking (created from the lead if needed). */
export async function customerForBooking(bookingId: string) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { customer: true } });
  if (!b) return null;
  if (b.customer) return b.customer;
  if (!b.leadId) return null;
  const customerId = await ensureCustomer(b.leadId, { address: b.address, city: b.city, state: b.state, zip: b.zip });
  await prisma.booking.update({ where: { id: b.id }, data: { customerId } });
  return prisma.customer.findUnique({ where: { id: customerId } });
}
