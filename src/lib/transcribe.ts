/**
 * Speech-to-text for Zoom Phone recordings. First asks Zoom for its own transcript
 * (needs scope phone:read:recording_transcript:admin and Zoom transcription turned on);
 * if Zoom has none, uses OpenAI (env OPENAI_API_KEY) on the audio file.
 */
import { getZoomToken, zoomApiConfigured } from "@/lib/zoomApi";

/** Every "text" value in Zoom's transcript JSON, in order. */
export function textsFromZoomTranscript(json: unknown): string {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (k === "text" && typeof x === "string") out.push(x);
        else walk(x);
      }
    }
  };
  walk(json);
  return out.join(" ");
}

async function zoomTranscript(recordingId: string): Promise<string | null> {
  if (!zoomApiConfigured()) return null;
  const res = await fetch(`https://api.zoom.us/v2/phone/recording_transcript/download/${encodeURIComponent(recordingId)}`, {
    headers: { Authorization: `Bearer ${await getZoomToken()}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const text = textsFromZoomTranscript(await res.json().catch(() => null));
  return text.trim() || null;
}

async function openaiTranscript(downloadUrl: string): Promise<string | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key || !zoomApiConfigured()) return null;
  const audio = await fetch(downloadUrl, { headers: { Authorization: `Bearer ${await getZoomToken()}` }, redirect: "follow", cache: "no-store" });
  if (!audio.ok) throw new Error(`Zoom recording download failed: ${audio.status}`);
  const form = new FormData();
  form.set("file", new Blob([await audio.arrayBuffer()], { type: audio.headers.get("content-type") ?? "audio/mpeg" }), "call.mp3");
  form.set("model", process.env.OPENAI_TRANSCRIBE_MODEL ?? "gpt-4o-mini-transcribe");
  form.set("language", "en");
  form.set("prompt", "Next Day Cleaning, NextDay Cleaning, house cleaning quote");
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
  if (!res.ok) throw new Error(`OpenAI transcription failed: ${data.error?.message ?? res.status}`);
  return data.text?.trim() || null;
}

export function transcriptionAvailable() {
  return zoomApiConfigured();
}

export async function transcribeRecording(recordingId: string, downloadUrl: string): Promise<{ text: string | null; source: "zoom" | "openai" | null }> {
  const z = await zoomTranscript(recordingId).catch(() => null);
  if (z) return { text: z, source: "zoom" };
  const o = await openaiTranscript(downloadUrl);
  return { text: o, source: o ? "openai" : null };
}

/** True when the agent names Next Day Cleaning ("Next Day", "Nextday", "next-day cleaning"…). */
export function mentionsNextDay(text: string): string | null {
  // The company name, not the everyday phrase "the next day".
  const patterns = [/\bnext[\s-]*day\s+clean/i, /\bnextday\b/i, /\b(from|with|at|calling|call|is)\s+next[\s-]*day\b/i];
  for (const p of patterns) {
    const i = text.search(p);
    if (i >= 0) return text.slice(Math.max(0, i - 60), i + 80).trim();
  }
  return null;
}
