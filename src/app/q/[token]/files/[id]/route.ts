import { prisma } from "@/lib/db";
import { isImage } from "@/lib/attachments";

export const dynamic = "force-dynamic";

/** Public (customer) download of a quote attachment. The secret quote token must match. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const a = await prisma.quoteAttachment.findUnique({ where: { id }, include: { quote: { select: { token: true } } } });
  if (!a || a.quote.token !== token) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.has("download") || !(isImage(a.mimeType) || a.mimeType === "application/pdf");
  const name = encodeURIComponent(a.filename);
  return new Response(new Uint8Array(a.data), {
    headers: {
      "Content-Type": a.mimeType,
      "Content-Length": String(a.size),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${name}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
