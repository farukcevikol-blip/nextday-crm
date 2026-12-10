import { prisma } from "@/lib/db";
import { getZoomToken, zoomApiConfigured } from "@/lib/zoomApi";

export const dynamic = "force-dynamic";

/**
 * Streams a Zoom Phone recording to the browser. Zoom's download_url needs an OAuth token,
 * so the CRM fetches it server-side (behind the CRM login) instead of exposing the URL.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rec = await prisma.recording.findUnique({ where: { id } });
  if (!rec) return new Response("Recording not found", { status: 404 });
  if (!zoomApiConfigured()) return new Response("Zoom API credentials are not set in Vercel", { status: 503 });

  const headers: Record<string, string> = { Authorization: `Bearer ${await getZoomToken()}` };
  const range = req.headers.get("range");
  if (range) headers.Range = range;
  const upstream = await fetch(rec.downloadUrl, { headers, redirect: "follow", cache: "no-store" });
  if (!upstream.ok && upstream.status !== 206) {
    return new Response(`Zoom returned ${upstream.status}: ${await upstream.text()}`, { status: 502 });
  }
  const out = new Headers();
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  if (!out.has("content-type")) out.set("content-type", "audio/mpeg");
  out.set("cache-control", "private, max-age=3600");
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
