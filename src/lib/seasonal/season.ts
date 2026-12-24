// Automatic "what time of year is it" theming for CalenDesk: a seasonal
// accent color, a light falling/floating particle effect, a small
// accessory drawn on the navbar logo, and a matching favicon — all picked
// purely from today's date, with no admin toggle. See applyTheme.ts (sets
// the CSS vars + favicon) and SeasonalEffects.tsx (the particle canvas +
// logo badge) for how this config is used.
//
// Adding a new season/holiday later: add a case to getSeason(), then an
// entry in SEASONS keyed by that name — everything else picks it up
// automatically.

export type Season = "christmas" | "halloween" | "valentines" | "spring" | "summer" | "default";

export function getSeason(date: Date = new Date()): Season {
  const month = date.getMonth(); // 0-indexed
  const day = date.getDate();

  if (month === 11 && day >= 1 && day <= 26) return "christmas"; // Dec 1–26
  if (month === 9 && day >= 15) return "halloween"; // Oct 15–31
  if (month === 1 && day >= 1 && day <= 14) return "valentines"; // Feb 1–14
  if (month >= 2 && month <= 4) return "spring"; // Mar–May
  if (month >= 5 && month <= 7) return "summer"; // Jun–Aug
  return "default"; // late Dec, Jan, late Feb, Sep, early Oct, Nov
}

export type ParticleShape = "snowflake" | "leaf" | "bat" | "heart" | "petal" | "bubble";

export type EffectConfig = {
  shapes: ParticleShape[];
  colors: string[];
  // "down" drifts like snow/leaves/petals, "up" floats like hearts/bubbles.
  direction: "down" | "up";
  density: number; // particles per 10,000px² of viewport, roughly
  minSize: number;
  maxSize: number;
  minSpeed: number; // px/frame at 60fps-normalized delta
  maxSpeed: number;
};

export type SeasonConfig = {
  label: string;
  theme: { accent: string; accentDark: string } | null; // null = leave the default blue
  effect: EffectConfig | null;
  accessory: "santa-hat" | "witch-hat" | "heart-pin" | "flower" | "sunglasses" | null;
  favicon: string; // path under /public
};

export const SEASONS: Record<Season, SeasonConfig> = {
  christmas: {
    label: "Christmas",
    theme: { accent: "#b91c1c", accentDark: "#7f1d1d" },
    effect: {
      shapes: ["snowflake"],
      colors: ["#ffffff", "#e0f2fe", "#bfdbfe"],
      direction: "down",
      density: 1.6,
      minSize: 3,
      maxSize: 7,
      minSpeed: 0.4,
      maxSpeed: 1.1,
    },
    accessory: "santa-hat",
    favicon: "/favicons/favicon-christmas.svg",
  },
  halloween: {
    label: "Halloween",
    theme: { accent: "#c2410c", accentDark: "#7c2d12" },
    effect: {
      shapes: ["leaf", "bat"],
      colors: ["#c2410c", "#7c2d12", "#a855f7", "#1c1917"],
      direction: "down",
      density: 1.1,
      minSize: 5,
      maxSize: 11,
      minSpeed: 0.3,
      maxSpeed: 0.9,
    },
    accessory: "witch-hat",
    favicon: "/favicons/favicon-halloween.svg",
  },
  valentines: {
    label: "Valentine's",
    theme: { accent: "#db2777", accentDark: "#9d174d" },
    effect: {
      shapes: ["heart"],
      colors: ["#db2777", "#f472b6", "#fecdd3"],
      direction: "up",
      density: 0.9,
      minSize: 5,
      maxSize: 10,
      minSpeed: 0.2,
      maxSpeed: 0.6,
    },
    accessory: "heart-pin",
    favicon: "/favicons/favicon-valentines.svg",
  },
  spring: {
    label: "Spring",
    theme: { accent: "#65a30d", accentDark: "#3f6212" },
    effect: {
      shapes: ["petal"],
      colors: ["#fbcfe8", "#f9a8d4", "#ffffff"],
      direction: "down",
      density: 0.8,
      minSize: 4,
      maxSize: 8,
      minSpeed: 0.3,
      maxSpeed: 0.7,
    },
    accessory: "flower",
    favicon: "/favicons/favicon-spring.svg",
  },
  summer: {
    label: "Summer",
    theme: { accent: "#f59e0b", accentDark: "#b45309" },
    effect: {
      shapes: ["bubble"],
      colors: ["#fde68a", "#fef3c7", "#ffffff"],
      direction: "up",
      density: 0.5,
      minSize: 4,
      maxSize: 9,
      minSpeed: 0.15,
      maxSpeed: 0.4,
    },
    accessory: "sunglasses",
    favicon: "/favicons/favicon-summer.svg",
  },
  default: {
    label: "Default",
    theme: null,
    effect: null,
    accessory: null,
    favicon: "/favicons/favicon-default.svg",
  },
};
