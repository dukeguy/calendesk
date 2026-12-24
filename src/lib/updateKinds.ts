import { UpdateKind } from "@/lib/supabaseClient";

// Shared between the Admin page (posting/managing entries) and the public
// Updates page (everyone reading them), so the labels/colors can't drift
// between the two places they're shown.
export const UPDATE_KIND_LABELS: Record<UpdateKind, string> = {
  added: "Added",
  fixed: "Fixed",
  changed: "Changed",
  removed: "Removed",
  testing: "Please test",
  note: "Note",
};

export const UPDATE_KIND_COLORS: Record<UpdateKind, string> = {
  added: "#dcfce7",
  fixed: "#dbeafe",
  changed: "#fef9c3",
  removed: "#fee2e2",
  testing: "#ede9fe",
  note: "#f3f4f6",
};

export const UPDATE_KIND_ORDER: UpdateKind[] = ["added", "fixed", "changed", "removed", "testing", "note"];
