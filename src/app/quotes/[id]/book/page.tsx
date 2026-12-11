import { redirect } from "next/navigation";

export default async function BookQuote({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/bookings/new?quote=${(await params).id}`);
}
