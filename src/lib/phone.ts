/** Normalize a US phone number to E.164 (+1XXXXXXXXXX). Returns null if it can't. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (input.trim().startsWith("+") && digits.length >= 8) return `+${digits}`;
  return null;
}

export function normalizeEmail(input: string | null | undefined): string | null {
  const e = input?.trim().toLowerCase();
  return e && e.includes("@") ? e : null;
}

/** "Ahmet ÖZER" and "ahmet ozer", "Erkam Kızılay" and "Erkam kizilay" compare equal. */
export function normalizeName(name: string): string {
  return name
    .replace(/ı/g, "i")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** +17035550123 -> (703) 555-0123 for display. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "–";
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}
