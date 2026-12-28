"use client";
import { useEffect, useId, useRef, useState } from "react";
import { STATES } from "@/lib/bookingOptions";
import { MIN_ADDRESS_QUERY, searchPhoton, type Address, type Suggestion } from "@/lib/addressSuggest";

const row = { display: "grid", gridTemplateColumns: "200px 1fr", gap: 12, alignItems: "center", marginBottom: 12 } as const;

/** Address, city, state and zip. Typing an address shows matches below it; picking one fills all four. It can also be typed by hand. `google`: search with Google (a key is set), else the free search. */
export function AddressFields({ google }: { google: boolean }) {
  const id = useId();
  const street = useRef<HTMLInputElement>(null);
  const city = useRef<HTMLInputElement>(null);
  const state = useRef<HTMLSelectElement>(null);
  const zip = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const request = useRef<AbortController>(undefined);
  const session = useRef(""); // Google bills one address search (typing + picking) as one session
  const [list, setList] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);

  function stop() {
    clearTimeout(timer.current);
    request.current?.abort();
  }
  useEffect(() => stop, []);

  function close() {
    stop();
    setList([]);
    setActive(-1);
  }

  function newRequest() {
    request.current?.abort();
    return (request.current = new AbortController()).signal;
  }

  async function load(params: Record<string, string>) {
    const signal = newRequest();
    session.current ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const res = await fetch(`/api/addresses?${new URLSearchParams({ ...params, session: session.current })}`, { signal });
    if (!res.ok) throw new Error("address search failed");
    return res.json();
  }

  function onType(value: string) {
    stop();
    // Not when a saved draft fills the form: nobody is typing then.
    if (document.activeElement !== street.current) return;
    if (value.trim().length < MIN_ADDRESS_QUERY) return close();
    timer.current = setTimeout(async () => {
      try {
        const q = value.trim();
        setList(google ? (await load({ q })).suggestions : await searchPhoton(q, newRequest()));
        setActive(-1);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setList([]); // search is down: the address can still be typed
      }
    }, 300);
  }

  async function pick(s: Suggestion) {
    close();
    let a = s.value ?? null;
    if (s.placeId) {
      try {
        a = (await load({ place: s.placeId })).address;
      } catch (e) {
        if ((e as Error).name === "AbortError") return; // typing again
      }
      session.current = "";
    }
    street.current!.value = a?.address ?? s.main;
    if (a) {
      city.current!.value = a.city;
      if (a.state) state.current!.value = a.state;
      zip.current!.value = a.zip;
    }
    street.current!.focus();
    // Tell the form, so its draft has the picked address too.
    zip.current!.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function onKey(e: React.KeyboardEvent) {
    if (!list.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i < 0 && step < 0 ? list.length - 1 : (i + step + list.length) % list.length));
    } else if (e.key === "Enter") {
      e.preventDefault(); // the list is open: don't send the quote
      if (active >= 0) pick(list[active]);
      else close();
    } else if (e.key === "Escape") close();
  }

  return (
    <>
      <div style={row}>
        <label htmlFor={`${id}-street`}>Address (optional)</label>
        <div className="addr">
          <input
            ref={street}
            id={`${id}-street`}
            name="address"
            placeholder="Start typing the address"
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            role="combobox"
            aria-expanded={list.length > 0}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={onKey}
            onBlur={close}
          />
          {list.length > 0 && (
            <ul id={`${id}-list`} role="listbox" className="addr-list" onMouseDown={(e) => e.preventDefault()}>
              {list.map((s, i) => (
                <li key={`${s.main}|${s.sub}|${s.placeId ?? ""}`} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => pick(s)}>
                  <strong>{s.main}</strong> <span>{s.sub}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div style={row}>
        <span>City / State / Zip</span>
        <span style={{ display: "flex", gap: 8, minWidth: 0 }}>
          <input ref={city} name="city" aria-label="City" style={{ flex: 1, width: 0, minWidth: 0 }} />
          <select ref={state} name="state" aria-label="State" defaultValue="VA">{STATES.map((s) => <option key={s}>{s}</option>)}</select>
          <input ref={zip} name="zip" aria-label="Zip" inputMode="numeric" style={{ width: 90 }} />
        </span>
      </div>
    </>
  );
}
