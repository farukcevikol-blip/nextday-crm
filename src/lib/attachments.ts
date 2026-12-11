/** Rules for files attached to quotes. Pure helpers (unit-tested). */

/** Vercel accepts request bodies up to 4.5 MB, so all files of one upload must fit in 4 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const ALLOWED: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
  csv: "text/csv",
};

export const ACCEPT = Object.keys(ALLOWED).map((e) => `.${e}`).join(",") + ",image/*";

/** Content type we store and serve, decided by the file extension (never trust the browser). Null = not allowed. */
export function attachmentType(filename: string): string | null {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  return ALLOWED[ext] ?? null;
}

export const isImage = (mime: string) => mime.startsWith("image/") && mime !== "image/heic";

export function safeFilename(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\r\n\t]+/g, "_").trim();
  return (cleaned || "file").slice(0, 120);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const attachmentUrl = (appUrl: string, token: string, id: string) => `${appUrl}/q/${token}/files/${id}`;
