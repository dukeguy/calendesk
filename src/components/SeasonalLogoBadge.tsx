"use client";

import { useEffect, useState } from "react";
import { getSeason, SEASONS, type SeasonConfig } from "@/lib/seasonal/season";

// A small SVG accessory perched on the corner of the navbar logo — a Santa
// hat at Christmas, a witch hat at Halloween, and so on (see season.ts).
// Rendered as its own absolutely-positioned overlay rather than baked into
// logo.svg, so the plain logo file never has to change.
//
// Computed on mount (not during render) so server and first client render
// both show nothing, then the right accessory pops in — avoids a
// hydration mismatch from the server not knowing "today" the same way.
export default function SeasonalLogoBadge() {
  const [accessory, setAccessory] = useState<SeasonConfig["accessory"]>(null);

  useEffect(() => {
    setAccessory(SEASONS[getSeason()].accessory);
  }, []);

  if (!accessory) return null;

  return (
    <span
      aria-hidden="true"
      style={{
        position: "absolute",
        top: -9,
        left: -6,
        width: 22,
        height: 22,
        pointerEvents: "none",
      }}
    >
      {renderAccessory(accessory)}
    </span>
  );
}

function renderAccessory(accessory: NonNullable<SeasonConfig["accessory"]>) {
  switch (accessory) {
    case "santa-hat":
      // A real Santa hat: a wide white fur CUFF wrapping the whole base of
      // the cone, and a separate white POMPOM only at the drooping tip —
      // not two blobs that both read as pompoms. The cone's previous base
      // was only ~2 units wide, too narrow for the cuff to visibly "wrap"
      // anything, which is what made it look wrong. Widened the base here
      // so the cuff spans it properly. Both white pieces get a thin grey
      // stroke (and the cone a touch of dark red) so they don't disappear
      // against the navbar's own white background.
      return (
        <svg width="22" height="22" viewBox="0 0 22 22" style={{ transform: "rotate(-8deg)" }}>
          {/* The badge sits above-left of the logo, so the hat needs to lean
              back over the icon (cuff along its top edge, pompom drooping
              left) rather than away from it — mirrored from how the raw
              path/cuff/pompom coordinates below are drawn. */}
          <g transform="scale(-1,1) translate(-22,0)">
            <path
              d="M2 16 C2 8 6 2 13 3 C17 3.6 18 6 15 9 C13 11 12 13 12 16 Z"
              fill="#c21807"
              stroke="#7f1d1d"
              strokeWidth="0.6"
            />
            <rect x="1" y="14" width="12" height="3" rx="1.5" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.6" />
            <circle cx="16" cy="8.5" r="2.2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.7" />
          </g>
        </svg>
      );
    case "witch-hat":
      return (
        <svg width="22" height="22" viewBox="0 0 22 22" style={{ transform: "rotate(-6deg)" }}>
          <path d="M10 1 L17 15 L3 15 Z" fill="#1c1917" />
          <rect x="2" y="14" width="16" height="2.6" rx="1.3" fill="#1c1917" />
          <rect x="7.5" y="13.3" width="4.5" height="3" fill="#a855f7" />
        </svg>
      );
    case "heart-pin":
      return (
        <svg width="18" height="18" viewBox="0 0 18 18" style={{ position: "absolute", top: -2, left: 2 }}>
          <path
            d="M9 16 C2 11 2 6 5.5 4.3 C7.5 3.3 9 4.6 9 6.3 C9 4.6 10.5 3.3 12.5 4.3 C16 6 16 11 9 16 Z"
            fill="#db2777"
          />
        </svg>
      );
    case "flower":
      return (
        <svg width="18" height="18" viewBox="0 0 18 18" style={{ position: "absolute", top: -4, left: 1 }}>
          <g fill="#f9a8d4">
            <circle cx="9" cy="5" r="3" />
            <circle cx="4.5" cy="8" r="3" />
            <circle cx="13.5" cy="8" r="3" />
            <circle cx="6.5" cy="11.5" r="3" />
            <circle cx="11.5" cy="11.5" r="3" />
          </g>
          <circle cx="9" cy="8.8" r="2.4" fill="#fde047" />
        </svg>
      );
    case "sunglasses":
      return (
        <svg width="22" height="14" viewBox="0 0 22 14" style={{ position: "absolute", top: 4, left: -4 }}>
          <rect x="1" y="3" width="8" height="7" rx="3" fill="#111827" />
          <rect x="13" y="3" width="8" height="7" rx="3" fill="#111827" />
          <rect x="9" y="5" width="4" height="1.6" fill="#111827" />
          <line x1="1" y1="5" x2="-2" y2="4" stroke="#111827" strokeWidth="1.4" />
          <line x1="21" y1="5" x2="24" y2="4" stroke="#111827" strokeWidth="1.4" />
        </svg>
      );
    default:
      return null;
  }
}
