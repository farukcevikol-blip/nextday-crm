"use client";
import { useState } from "react";
import { ACCEPT, MAX_UPLOAD_BYTES, formatSize } from "@/lib/attachments";

/** Shrinks a big phone photo to max 1600px JPEG so uploads stay small. Other files are kept as they are. */
async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 700 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

/** File/picture input for quote attachments (field name "files"). */
export function FilePicker() {
  const [picked, setPicked] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const total = picked.reduce((n, f) => n + f.size, 0);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    setBusy(true);
    const files = await Promise.all(Array.from(input.files ?? []).map(shrink));
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    setPicked(files);
    setBusy(false);
  }

  return (
    <div>
      <input type="file" name="files" multiple accept={ACCEPT} onChange={onChange} />
      <div style={{ fontSize: 13, color: "#667085", marginTop: 6 }}>
        Pictures, PDF, Word, Excel. Max 4 MB together (big photos are made smaller automatically).
      </div>
      {busy && <div style={{ fontSize: 13 }}>Preparing files…</div>}
      {picked.length > 0 && (
        <div style={{ fontSize: 13, marginTop: 6, color: total > MAX_UPLOAD_BYTES ? "var(--danger)" : "#344054" }}>
          {picked.map((f) => `${f.name} (${formatSize(f.size)})`).join(", ")}
          {total > MAX_UPLOAD_BYTES && " · too big, remove some files"}
        </div>
      )}
    </div>
  );
}
