export const CATEGORIES = [
  "Nails",
  "Toes",
  "Waxing",
  "Eyelash/brow Extensions/Tints/Lifts",
  "Cambridge",
] as const;

export type Category = (typeof CATEGORIES)[number];

// Background color per category, used everywhere a service/category needs a
// visual tag: the Services list, and the background of appointments in the
// calendar.
const CATEGORY_COLORS: Record<Category, string> = {
  Nails: "#06b6d4", // cyan
  Toes: "#eab308", // yellow
  Waxing: "#ec4899", // pink
  "Eyelash/brow Extensions/Tints/Lifts": "#ec4899", // pink
  Cambridge: "#8b5cf6", // purple
};

// Text color to pair with each background so labels stay readable
// (yellow needs dark text, the rest read fine in white).
const CATEGORY_TEXT_COLORS: Record<Category, string> = {
  Nails: "#ffffff",
  Toes: "#1a1a1a",
  Waxing: "#ffffff",
  "Eyelash/brow Extensions/Tints/Lifts": "#ffffff",
  Cambridge: "#ffffff",
};

const FALLBACK_COLOR = "#9ca3af"; // neutral gray for services with no category set
const FALLBACK_TEXT_COLOR = "#ffffff";

export function getCategoryColor(category: string | null | undefined): string {
  if (category && (CATEGORIES as readonly string[]).includes(category)) {
    return CATEGORY_COLORS[category as Category];
  }
  return FALLBACK_COLOR;
}

export function getCategoryTextColor(category: string | null | undefined): string {
  if (category && (CATEGORIES as readonly string[]).includes(category)) {
    return CATEGORY_TEXT_COLORS[category as Category];
  }
  return FALLBACK_TEXT_COLOR;
}
