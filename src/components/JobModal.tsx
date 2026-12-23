"use client";
import { useEffect, useState } from "react";

export type JobDetail = {
  heading: string;
  day: string;
  name: string;
  customerHref: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  tags: string[];
  services: string | null;
  staffNotes: string | null;
  customerNotes: string | null;
  frequency: string | null;
  date: string;
  time: string;
  team: string;
  total: string | null;
  href: string;
  repeat: boolean;
};

const initials = (n: string) =>
  n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

/** Clicking a job on the scheduler opens its summary (like Launch27) instead of leaving the page. */
export function JobModal({ details }: { details: Record<string, JobDetail> }) {
  const [open, setOpen] = useState<JobDetail | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab still works
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-job]");
      const d = a && details[a.dataset.job ?? ""];
      if (!d) return;
      e.preventDefault();
      setOpen(d);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [details]);
  if (!open) return null;
  const d = open;
  const name = d.customerHref ? <a href={d.customerHref}>{d.name}</a> : d.name;
  return (
    <div className="modal-back" onClick={() => setOpen(null)}>
      <div className="modal jm" role="dialog" aria-modal="true" aria-label={d.heading} onClick={(e) => e.stopPropagation()}>
        <div className="jm-head">
          <div className="jm-avatar">{initials(d.name)}</div>
          <div className="jm-title">
            <h2>{name}</h2>
            <div className="jm-when">{d.day} · {d.time}</div>
            {d.tags.length > 0 && <div className="job-tags">{d.tags.map((t) => <span key={t} className="job-tag">{t}</span>)}</div>}
          </div>
          <button type="button" className="modal-x" aria-label="Close" onClick={() => setOpen(null)}>×</button>
        </div>

        <div className="jm-body">
          <div className="jm-main">
            <section className="jm-sec">
              <h3>Customer</h3>
              {d.address && (
                <div className="jm-line">
                  <span className="jm-ic">📍</span>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.address)}`} target="_blank" rel="noreferrer">{d.address}</a>
                </div>
              )}
              {d.phone && <div className="jm-line"><span className="jm-ic">📞</span><a href={`tel:${d.phone}`}>{d.phone}</a></div>}
              {d.email && <div className="jm-line"><span className="jm-ic">✉️</span><a href={`mailto:${d.email}`}>{d.email}</a></div>}
              {d.customerHref && <a className="jm-more" href={d.customerHref}>Open customer page →</a>}
            </section>
            <section className="jm-sec">
              <h3>Services</h3>
              <div>{d.services ?? <span className="muted-s">Not set</span>}</div>
            </section>
            <section className="jm-note jm-note-staff">
              <h3>Staff notes</h3>
              {d.staffNotes ? <div className="pre">{d.staffNotes}</div> : <span className="muted-s">No notes</span>}
            </section>
            <section className="jm-note jm-note-cust">
              <h3>Customer notes</h3>
              {d.customerNotes ? <div className="pre">{d.customerNotes}</div> : <span className="muted-s">No notes</span>}
            </section>
          </div>

          <aside className="jm-side">
            <h3>Summary</h3>
            <dl className="jm-sum">
              <dt>Frequency</dt><dd>{d.frequency ?? "–"}</dd>
              <dt>Date</dt><dd>{d.date}</dd>
              <dt>Time</dt><dd>{d.time}</dd>
              <dt>Team</dt><dd><span className={d.team === "Not assigned" ? "jm-badge jm-badge-warn" : "jm-badge"}>{d.team}</span></dd>
            </dl>
            {d.total && <div className="jm-total"><span>Total</span><strong>{d.total}</strong></div>}
            {d.repeat && <p className="muted-s" style={{ marginTop: 12 }}>Upcoming visit of a recurring booking. Changes are made on the booking.</p>}
          </aside>
        </div>

        <div className="jm-foot">
          <button type="button" onClick={() => setOpen(null)}>Close</button>
          <span style={{ flex: 1 }} />
          {d.customerHref && <a className="btn-ghost" href={d.customerHref}>Customer</a>}
          <a className="btn-primary" href={d.href}>Edit · Assign team · Cancel</a>
        </div>
      </div>
    </div>
  );
}
