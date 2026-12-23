"use client";
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

export type MapPoint = { id: string; lat: number; lng: number; color: string; title: string; team: string; time: string; day: string; service: string | null; href: string | null };

const pin = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="40" viewBox="0 0 28 40"><path d="M14 1C7 1 1.5 6.4 1.5 13.3 1.5 22.5 14 39 14 39s12.5-16.5 12.5-25.7C26.5 6.4 21 1 14 1z" fill="${color}" stroke="#1d2433" stroke-width="1.5"/><circle cx="14" cy="13.5" r="5" fill="#fff" stroke="#1d2433" stroke-width="1.5"/></svg>`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Bookings as pins on a map, coloured by team (like Launch27's Map View). Map tiles: OpenStreetMap (no key; fine for a small team). */
export function BookingMap({ points }: { points: MapPoint[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | undefined;
    let gone = false;
    import("leaflet").then((L) => {
      if (gone || !box.current) return;
      map = L.map(box.current, { scrollWheelZoom: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      const markers = points.map((p) =>
        L.marker([p.lat, p.lng], { icon: L.divIcon({ html: pin(p.color), className: "map-pin", iconSize: [28, 40], iconAnchor: [14, 39], popupAnchor: [0, -34] }), title: p.title })
          .bindPopup(
            `<strong>${esc(p.title)}</strong><br>${esc(p.day)} · ${esc(p.time)}<br>${esc(p.team)}${p.service ? `<br>${esc(p.service)}` : ""}${p.href ? `<br><a href="${esc(p.href)}" data-job="${esc(p.id)}">Open booking</a>` : ""}`,
          )
          .addTo(map!),
      );
      if (markers.length) map.fitBounds(L.featureGroup(markers).getBounds().pad(0.15), { maxZoom: 13 });
      else map.setView([38.9, -77.15], 10); // DC / Northern Virginia
    });
    return () => {
      gone = true;
      map?.remove();
    };
  }, [points]);
  return <div ref={box} className="booking-map" />;
}
