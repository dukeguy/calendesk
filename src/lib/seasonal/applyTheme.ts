"use client";

import { getSeason, SEASONS } from "./season";

// Swaps in the seasonal accent color (--accent/--accent-dark, read by
// globals.css) and the matching favicon. Called once on mount by
// SeasonalEffects — client-only since it touches document directly, and
// deliberately does nothing server-side so there's no flash-of-wrong-icon
// risk from a server/client date mismatch (the default theme/favicon is
// what's in the initial HTML either way).
export function applySeasonalTheme(date: Date = new Date()): void {
  const season = getSeason(date);
  const config = SEASONS[season];

  const root = document.documentElement.style;
  if (config.theme) {
    root.setProperty("--accent", config.theme.accent);
    root.setProperty("--accent-dark", config.theme.accentDark);
  } else {
    root.removeProperty("--accent");
    root.removeProperty("--accent-dark");
  }

  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"][data-seasonal]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    link.dataset.seasonal = "true";
    document.head.appendChild(link);
  }
  link.href = config.favicon;
}
