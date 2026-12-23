"use client";
import { useState } from "react";
import { SERVICE_TYPES, frequencyFor } from "@/lib/bookingOptions";

const HOUSE = SERVICE_TYPES["Onetime Cleaning"];
const MOVE = SERVICE_TYPES["Move in/Move out"];
const SERVICES = ["Standard Cleaning", "Deep Cleaning", "Move In / Move Out", "Post-Construction", "Office Cleaning"];
const FREQ = ["One-time", "Weekly", "Every 2 weeks", "Every 4 weeks"];
const row = { display: "grid", gridTemplateColumns: "200px 1fr", gap: 12, alignItems: "center", marginBottom: 12 } as const;

/** usual["<package>|<Launch27 frequency>"] = typical service price from past bookings. */
export function QuotePackage({ usual }: { usual: Record<string, number> }) {
  const [service, setService] = useState(SERVICES[0]);
  const [pkg, setPkg] = useState("");
  const [freq, setFreq] = useState(FREQ[0]);
  const [price, setPrice] = useState("");
  const [touched, setTouched] = useState(false);
  const isMove = /move/i.test(service);
  const list = isMove ? MOVE : HOUSE;
  const hint = pkg ? usual[`${pkg}|${frequencyFor(freq)}`] : undefined;

  function update(p: string, f: string) {
    const u = p ? usual[`${p}|${frequencyFor(f)}`] : undefined;
    if (u && !touched) setPrice(String(u));
  }

  return (
    <>
      <label style={row}>
        Service
        <select name="service" value={service} onChange={(e) => { setService(e.target.value); if (/move/i.test(e.target.value) !== isMove) setPkg(""); }}>
          {SERVICES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </label>
      <label style={row}>
        Package
        <select name="package" value={pkg} style={{ width: "100%", minWidth: 0 }} onChange={(e) => { setPkg(e.target.value); update(e.target.value, freq); }}>
          <option value="">– choose –</option>
          {list.map((p) => <option key={p}>{p}</option>)}
        </select>
      </label>
      <label style={row}>
        Frequency
        <select name="frequency" value={freq} onChange={(e) => { setFreq(e.target.value); update(pkg, e.target.value); }}>
          {FREQ.map((s) => <option key={s}>{s}</option>)}
        </select>
      </label>
      <label style={row}>
        Price ($)
        <span>
          <input name="price" required inputMode="decimal" placeholder="180" value={price} onChange={(e) => { setPrice(e.target.value); setTouched(true); }} style={{ width: "100%" }} />
          {hint ? <span className="muted-s">Usual price for this package: ${hint}{touched && String(hint) !== price ? <> · <a href="#" onClick={(e) => { e.preventDefault(); setPrice(String(hint)); setTouched(false); }}>use it</a></> : null}</span> : null}
        </span>
      </label>
    </>
  );
}
