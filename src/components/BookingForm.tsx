"use client";
import { useState } from "react";
import { createBooking } from "@/lib/bookings";
import { FREQUENCIES, PAYMENT_METHODS, SERVICE_TYPES, STATES, bookingTotals, packageHours } from "@/lib/bookingOptions";
import { minutesLabel } from "@/lib/calendar";

export type BookingDefaults = {
  quoteId?: string;
  leadId?: string;
  customerId?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  frequency: string;
  serviceType: string;
  servicePrice?: number;
  date: string;
  agentId?: string;
  notes?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
};

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;
const num = (s: string) => (s.trim() === "" ? 0 : Number(s));
const TIMES = Array.from({ length: 30 }, (_, i) => 6 * 60 + i * 30); // 6:00 AM – 8:30 PM

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bk-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bk-row">
      <label>{label}</label>
      <div className="bk-fields">{children}</div>
    </div>
  );
}

export function BookingForm({
  d,
  teams,
  agents,
  error,
}: {
  d: BookingDefaults;
  teams: { id: string; name: string }[];
  agents: { id: string; name: string }[];
  error?: string;
}) {
  const [type, setType] = useState(d.serviceType);
  const [pkg, setPkg] = useState(SERVICE_TYPES[d.serviceType]?.[0] ?? "");
  const [start, setStart] = useState(9 * 60);
  const [end, setEnd] = useState(9 * 60 + (packageHours(SERVICE_TYPES[d.serviceType]?.[0]) ?? 3) * 60);
  const [service, setService] = useState(d.servicePrice != null ? String(d.servicePrice) : "");
  const [extras, setExtras] = useState("");
  const [discount, setDiscount] = useState("");
  const [adjustment, setAdjustment] = useState("");
  const [finalPrice, setFinalPrice] = useState("");
  const [tip, setTip] = useState("");
  const [payment, setPayment] = useState("Credit card");

  const t = bookingTotals({
    service: num(service),
    extras: num(extras),
    discount: num(discount),
    adjustment: num(adjustment),
    finalPrice: finalPrice.trim() === "" ? null : Number(finalPrice),
    tip: num(tip),
  });

  function pickPackage(p: string) {
    setPkg(p);
    const h = packageHours(p);
    if (h) setEnd(Math.min(start + h * 60, 22 * 60));
  }
  function pickStart(m: number) {
    setEnd(m + (end - start));
    setStart(m);
  }

  return (
    <form action={createBooking} className="bk">
      {d.quoteId && <input type="hidden" name="quoteId" value={d.quoteId} />}
      {d.leadId && <input type="hidden" name="leadId" value={d.leadId} />}
      {d.customerId && <input type="hidden" name="customerId" value={d.customerId} />}
      <input type="hidden" name="total" value={t.total} />
      <div className="bk-main">
        {error && <p style={{ color: "#b42318", fontWeight: 600 }}>⚠️ {error}</p>}
        <Section title="Who">
          <Row label="Email*"><input name="email" type="email" placeholder="Email*" defaultValue={d.email} /></Row>
          <Row label="Name*">
            <input name="firstName" placeholder="First Name*" defaultValue={d.firstName} required />
            <input name="lastName" placeholder="Last Name*" defaultValue={d.lastName} />
          </Row>
        </Section>

        <Section title="Where">
          <Row label="Address*"><input name="address" placeholder="Street address" required style={{ flex: 1 }} defaultValue={d.address} /></Row>
          <Row label="">
            <input name="city" placeholder="City*" required defaultValue={d.city} />
            <select name="state" defaultValue={d.state || "VA"} style={{ width: 80 }}>{STATES.map((s) => <option key={s}>{s}</option>)}</select>
            <input name="zip" placeholder="Zip*" required defaultValue={d.zip} style={{ width: 100 }} inputMode="numeric" />
          </Row>
          <Row label="Phone*"><input name="phone" placeholder="Phone*" defaultValue={d.phone} required /></Row>
          <Row label="">
            <label className="bk-check"><input type="checkbox" name="smsReminders" defaultChecked /> Send me reminders about my booking via text message</label>
          </Row>
        </Section>

        <Section title="What">
          <Row label="Frequency of Service*">
            <select name="frequency" defaultValue={d.frequency} style={{ flex: 1 }}>{FREQUENCIES.map((f) => <option key={f}>{f}</option>)}</select>
          </Row>
          <Row label="Type of Service*">
            <select
              name="serviceType"
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                pickPackage(SERVICE_TYPES[e.target.value][0]);
              }}
              style={{ flex: 1 }}
            >
              {Object.keys(SERVICE_TYPES).map((s) => <option key={s}>{s}</option>)}
            </select>
          </Row>
          <Row label="">
            <select name="package" value={pkg} onChange={(e) => pickPackage(e.target.value)} style={{ flex: 1 }}>
              {SERVICE_TYPES[type].map((p) => <option key={p}>{p}</option>)}
            </select>
          </Row>
          <Row label="Extra Labor Hour(s)"><input name="extraHours" type="number" min={0} step={0.5} placeholder="0" style={{ width: 100 }} /></Row>
          <Row label="Service price*">
            <span className="bk-money">$<input name="servicePrice" inputMode="decimal" value={service} onChange={(e) => setService(e.target.value)} required /></span>
          </Row>
          <Row label="Extras">
            <span className="bk-money">$<input name="extrasAmount" inputMode="decimal" value={extras} onChange={(e) => setExtras(e.target.value)} placeholder="0.00" /></span>
          </Row>
          <Row label="Discount Code">
            <input name="discountCode" placeholder="or leave this blank" />
            <span className="bk-money">$<input name="discountAmount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="discount" /></span>
          </Row>
          <Row label="Price Adjustment">
            <span className="bk-money">$<input name="adjustment" inputMode="decimal" value={adjustment} onChange={(e) => setAdjustment(e.target.value)} placeholder="amount to adjust" disabled={finalPrice.trim() !== ""} /></span>
            <span style={{ color: "var(--muted)" }}>or</span>
            <span className="bk-money">$<input name="finalPrice" inputMode="decimal" value={finalPrice} onChange={(e) => setFinalPrice(e.target.value)} placeholder="final price" /></span>
          </Row>
          <Row label="Tip">
            <span className="bk-money">$<input name="tip" inputMode="decimal" value={tip} onChange={(e) => setTip(e.target.value)} placeholder="0.00" /></span>
          </Row>
        </Section>

        <Section title="Payment">
          <Row label="Payment method">
            <select name="paymentMethod" value={payment} onChange={(e) => setPayment(e.target.value)}>{PAYMENT_METHODS.map((p) => <option key={p}>{p}</option>)}</select>
          </Row>
          {payment === "Credit card" && (
            <Row label="">
              <span style={{ fontSize: 13, color: "var(--muted)" }}>
                For safety the CRM does not store card numbers. Take the card in Launch27 (or a payment link) when you enter this booking there.
              </span>
            </Row>
          )}
        </Section>

        <Section title="When">
          <Row label="Date / Time*">
            <input name="date" type="date" defaultValue={d.date} required />
            <select name="startMin" value={start} onChange={(e) => pickStart(Number(e.target.value))}>
              {TIMES.map((m) => <option key={m} value={m}>{minutesLabel(m)}</option>)}
            </select>
            <span>to</span>
            <select name="endMin" value={end} onChange={(e) => setEnd(Number(e.target.value))}>
              {TIMES.concat([21 * 60, 21 * 60 + 30, 22 * 60]).filter((m) => m > start).map((m) => <option key={m} value={m}>{minutesLabel(m)}</option>)}
            </select>
          </Row>
        </Section>

        <Section title="Assign Teams">
          <Row label="Assign to">
            <select name="teamId" defaultValue="" style={{ flex: 1 }}>
              <option value="">Not assigned yet</option>
              {teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Row>
          <Row label="Team requested">
            <select name="requestedTeamId" defaultValue="" style={{ flex: 1 }}>
              <option value="">–</option>
              {teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Row>
          <Row label=""><label className="bk-check"><input type="checkbox" name="teamHasKey" /> Team has key</label></Row>
        </Section>

        <Section title="Notes and Comments">
          <Row label="By Staff"><textarea name="notes" rows={3} defaultValue={d.notes} style={{ flex: 1 }} /></Row>
          <Row label="By Customer"><textarea name="customerNotes" rows={3} style={{ flex: 1 }} /></Row>
          <Row label="Booked by (agent)">
            <select name="agentId" defaultValue={d.agentId ?? ""}>
              <option value="">–</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Row>
        </Section>
      </div>

      <aside className="bk-side">
        <div className="bk-summary">
          <h3>Summary</h3>
          <dl>
            <dt>Service</dt><dd>{money(t.service)}</dd>
            <dt>Extras</dt><dd>{money(t.extras)}</dd>
            <dt>Discount</dt><dd>({money(t.discount)})</dd>
            <dt>Adjustment</dt><dd>{money(t.adjustment)}</dd>
            <dt>Tip</dt><dd>{money(t.tip)}</dd>
          </dl>
          <div className="bk-total"><span>TOTAL</span><span>{money(t.total)}</span></div>
        </div>
        <button type="submit" className="bk-btn">Create Booking</button>
        <a href={d.quoteId ? `/quotes/${d.quoteId}` : d.customerId ? `/customers/${d.customerId}` : "/scheduler"} className="bk-btn back">Back</a>
      </aside>
    </form>
  );
}
