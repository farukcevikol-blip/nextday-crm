/**
 * What was typed in a form, kept in this browser tab (sessionStorage) until the form is saved,
 * so a refresh or a crashed page does not lose it. Files can't be stored, only the fact that some were picked.
 */
export type Draft = { fields: Record<string, string | boolean>; files: boolean };

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isField = (e: Element): e is Field =>
  (e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement) && !!e.name && e.type !== "hidden" && e.type !== "password"; // passwords are never stored
const fieldsOf = (form: HTMLFormElement) => Array.from(form.elements).filter(isField);

export function saveDraft(key: string, form: HTMLFormElement) {
  const d: Draft = { fields: {}, files: false };
  for (const el of fieldsOf(form)) {
    if (el instanceof HTMLInputElement && el.type === "file") d.files ||= !!el.files?.length;
    else d.fields[el.name] = el instanceof HTMLInputElement && el.type === "checkbox" ? el.checked : el.value;
  }
  try {
    sessionStorage.setItem(key, JSON.stringify(d));
  } catch {} // storage full or blocked: the form still works
}

export function readDraft(key: string): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

export function clearDraft(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {}
}

/** Fills the form like a user would, so fields that React controls (package, price, times) follow too. */
export async function fillDraft(form: HTMLFormElement, d: Draft) {
  // Twice: picking a package or a start time changes other fields, the second pass puts those back.
  for (let pass = 0; pass < 2; pass++) {
    for (const name of Object.keys(d.fields)) {
      const el = fieldsOf(form).find((x) => x.name === name);
      const value = d.fields[name];
      if (!el) continue;
      if (typeof value === "boolean") {
        if (el instanceof HTMLInputElement && el.checked !== value) el.click();
      } else if (el.value !== value) {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else continue;
      await new Promise((r) => setTimeout(r)); // let React show the options that depend on this field
    }
  }
}
