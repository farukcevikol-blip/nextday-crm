"use client";
import { useRouter } from "next/navigation";
import { FILTERS } from "@/lib/bookingList";

export function BookingFilter({ value }: { value: string }) {
  const router = useRouter();
  return (
    <select
      value={value}
      onChange={(e) => router.push(e.target.value === "all" ? "/bookings" : `/bookings?filter=${e.target.value}`)}
      style={{ minWidth: 240, fontSize: 15, padding: "9px 12px" }}
    >
      {FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
    </select>
  );
}
