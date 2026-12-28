"use client";
import { useState } from "react";

/** A link in a one-line box with a Copy button. */
export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <div style={{ display: "flex", gap: 8 }}>
      <input readOnly value={url} aria-label="Link" onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
      <button type="button" onClick={async () => { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 2500); }}>
        {done ? "✓ Copied" : "Copy link"}
      </button>
    </div>
  );
}
