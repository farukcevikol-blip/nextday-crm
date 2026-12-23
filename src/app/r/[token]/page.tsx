import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { submitRating } from "@/lib/ratingActions";
import { COMPANY } from "@/lib/quoteTemplates";
import { dateToDay, label } from "@/lib/calendar";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rate your cleaning · Next Day Cleaning", robots: { index: false } };

const card = { background: "#fff", borderRadius: 12, padding: 24, boxShadow: "0 1px 4px rgba(0,0,0,.08)", marginBottom: 16 };

export default async function RatePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ stars?: string; done?: string; error?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const b = await prisma.booking.findUnique({ where: { ratingToken: token }, include: { team: true, customer: true, lead: true } });
  if (!b) notFound();
  const pre = Number(sp.stars) >= 1 && Number(sp.stars) <= 5 ? Number(sp.stars) : b.rating ?? 0;
  const name = (b.customer ?? b.lead)?.name?.split(/\s+/)[0];
  const date = b.serviceDate ? label(dateToDay(b.serviceDate), { weekday: "long", month: "long", day: "numeric" }) : null;
  const review = process.env.GOOGLE_REVIEW_URL;

  return (
    <div style={{ position: "fixed", inset: 0, overflow: "auto", background: "#f5f6f8", zIndex: 10 }}>
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "24px 16px", fontFamily: "system-ui, sans-serif", color: "#1d1d1f" }}>
        <img src="/logo.webp" alt={COMPANY.name} style={{ width: 170, height: "auto", display: "block", margin: "4px 0 20px" }} />
        <div style={card}>
          {sp.done || (b.rating && !sp.stars) ? (
            <>
              <h2 style={{ marginTop: 0 }}>Thank you{name ? `, ${name}` : ""}! 💚</h2>
              <p className="stars" style={{ fontSize: 32, margin: "8px 0", color: "#f5a623" }}>{"★".repeat(b.rating ?? 0)}{"☆".repeat(5 - (b.rating ?? 0))}</p>
              {(b.rating ?? 0) >= 4 && review ? (
                <>
                  <p>Would you share it on Google? It helps a small local business like ours a lot.</p>
                  <a href={review} style={{ display: "block", textAlign: "center", padding: 14, background: "var(--brand)", color: "#fff", borderRadius: 10, textDecoration: "none", fontWeight: 700 }}>Leave a Google review</a>
                </>
              ) : (b.rating ?? 0) <= 3 ? (
                <p>We are sorry it wasn't perfect. Our office will reach out to make it right. You can also call us at {COMPANY.phone}.</p>
              ) : (
                <p>We appreciate your feedback and look forward to seeing you again.</p>
              )}
            </>
          ) : (
            <form action={submitRating}>
              <input type="hidden" name="token" value={token} />
              <h2 style={{ marginTop: 0 }}>How was your cleaning{date ? ` on ${date}` : ""}?</h2>
              {b.team && <p style={{ color: "#666", marginTop: -6 }}>Team: {b.team.name}</p>}
              {sp.error && <p style={{ color: "var(--danger)" }}>Please pick 1 to 5 stars.</p>}
              <div className="star-pick big" style={{ margin: "10px 0 16px" }}>
                {[5, 4, 3, 2, 1].map((n) => (
                  <label key={n} title={`${n} star${n > 1 ? "s" : ""}`}>
                    <input type="radio" name="rating" value={n} defaultChecked={pre === n} required />★
                  </label>
                ))}
              </div>
              <textarea name="comment" rows={4} placeholder="Tell us more (optional)" style={{ width: "100%", boxSizing: "border-box", padding: 10, borderRadius: 8, border: "1px solid #d0d5dd", font: "inherit" }} />
              <button type="submit" style={{ width: "100%", marginTop: 12, padding: 14, fontSize: 17, fontWeight: 700, color: "#fff", background: "var(--brand)", border: 0, borderRadius: 10, cursor: "pointer" }}>
                Send rating
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
