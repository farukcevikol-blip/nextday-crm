import { prisma } from "@/lib/db";
import { bookingWhere } from "@/lib/bookingList";
import { dateToDay, minutesLabel } from "@/lib/calendar";
import { toCsv } from "@/lib/customerCsv";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const view = sp.get("view") === "cancelled" ? "cancelled" : "active";
  const rows = await prisma.booking.findMany({
    where: bookingWhere(view, sp.get("filter") ?? "all"),
    orderBy: [{ serviceDate: "asc" }, { startMin: "asc" }],
    include: { lead: true, customer: true, team: true, agent: true },
  });
  const csv = toCsv(
    ["Date", "Start", "End", "Customer", "Phone", "Email", "Address", "City", "State", "Zip", "Frequency", "Service", "Package", "Team", "Total", "Payment", "Status", "Booked by"],
    rows.map((b) => {
      const who = b.customer ?? b.lead;
      return [
        b.serviceDate ? dateToDay(b.serviceDate) : "",
        b.startMin != null ? minutesLabel(b.startMin) : "",
        b.startMin != null && b.durationMin ? minutesLabel(b.startMin + b.durationMin) : "",
        who?.name, who?.phone, who?.email, b.address, b.city, b.state, b.zip, b.frequency, b.serviceType, b.package,
        b.team?.name, b.amount != null ? Number(b.amount).toFixed(2) : "", b.paymentMethod, b.status.toLowerCase(), b.agent?.name,
      ];
    }),
  );
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${view}-bookings.csv"` },
  });
}
