import { getCategoryColor, getCategoryTextColor } from "@/lib/categories";

export default function CategoryBadge({ category }: { category: string | null }) {
  if (!category) {
    return <span style={{ color: "#999", fontSize: 13 }}>—</span>;
  }

  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        background: getCategoryColor(category),
        color: getCategoryTextColor(category),
        whiteSpace: "nowrap",
      }}
    >
      {category}
    </span>
  );
}
