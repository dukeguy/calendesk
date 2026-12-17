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

const UNCATEGORIZED = "Uncategorized";

/** Where a category sorts: its index in CATEGORIES, or last if unset/unknown. */
export function categoryRank(category: string | null | undefined): number {
  if (!category) return CATEGORIES.length;
  const idx = (CATEGORIES as readonly string[]).indexOf(category);
  return idx === -1 ? CATEGORIES.length : idx;
}

/**
 * Groups items by category (in CATEGORIES order, "Uncategorized" last),
 * sorting each group by `position`. Used so the Services page and the
 * booking form always show services grouped by category first, then in
 * the order set within that category.
 */
export function groupByCategory<T extends { category: string | null; position: number }>(
  items: T[]
): { category: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.category ?? UNCATEGORIZED;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  const order = [...CATEGORIES, UNCATEGORIZED];
  return order
    .filter((cat) => groups.has(cat))
    .map((cat) => ({
      category: cat,
      items: [...groups.get(cat)!].sort((a, b) => a.position - b.position),
    }));
}
