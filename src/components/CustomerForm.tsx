import { KeepForm } from "@/components/KeepForm";
import { saveCustomer } from "@/lib/customers";
import { STATES } from "@/lib/bookingOptions";
import { formatPhone } from "@/lib/phone";

export function CustomerForm({ c }: { c?: { id: string; name: string | null; email: string | null; phone: string | null; address: string | null; city: string | null; state: string | null; zip: string | null; notes: string | null; active: boolean; updatedAt: Date } }) {
  const row = { display: "grid", gridTemplateColumns: "140px 1fr", gap: 12, alignItems: "center", marginBottom: 10 };
  return (
    <KeepForm action={saveCustomer} draftVersion={c?.updatedAt.toISOString()} className="card" style={{ maxWidth: 600, marginTop: 10 }}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <label style={row}>Name <input name="name" defaultValue={c?.name ?? ""} /></label>
      <label style={row}>Email <input name="email" type="email" defaultValue={c?.email ?? ""} /></label>
      <label style={row}>Phone <input name="phone" defaultValue={c?.phone?.startsWith("+1") ? formatPhone(c.phone) : c?.phone ?? ""} /></label>
      <label style={row}>Address <input name="address" defaultValue={c?.address ?? ""} /></label>
      <div style={row}>
        <span>City / State / Zip</span>
        <span style={{ display: "flex", gap: 8 }}>
          <input name="city" defaultValue={c?.city ?? ""} style={{ flex: 1 }} />
          <select name="state" defaultValue={c?.state ?? "VA"}>{STATES.map((s) => <option key={s}>{s}</option>)}</select>
          <input name="zip" defaultValue={c?.zip ?? ""} style={{ width: 90 }} />
        </span>
      </div>
      <label style={row}>Notes <textarea name="notes" rows={3} defaultValue={c?.notes ?? ""} /></label>
      {c && <label style={{ display: "block", marginBottom: 10 }}><input type="checkbox" name="active" defaultChecked={c.active} /> Active</label>}
      <button type="submit">Save customer</button>
    </KeepForm>
  );
}
