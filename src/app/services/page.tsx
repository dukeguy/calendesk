"use client";

import { useEffect, useState, FormEvent, ReactNode } from "react";
import AuthGuard from "@/components/AuthGuard";
import AdminGuard from "@/components/AdminGuard";
import NavBar from "@/components/NavBar";
import { supabase, Service } from "@/lib/supabaseClient";
import { CATEGORIES, groupByCategory } from "@/lib/categories";
import CategoryBadge from "@/components/CategoryBadge";
import { useDragReorder } from "@/lib/useDragReorder";

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ServicesPageInner() {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [duration, setDuration] = useState("30");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("services")
      .select("*")
      .order("position", { ascending: true });
    if (error) setError(error.message);
    else setServices(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function openAddForm() {
    setEditingId(null);
    setName("");
    setDuration("30");
    setPrice("");
    setCategory("");
    setError(null);
    setFormOpen(true);
  }

  function openEditForm(s: Service) {
    setEditingId(s.id);
    setName(s.name);
    setDuration(String(s.duration_minutes));
    setPrice(s.price != null ? String(s.price) : "");
    setCategory(s.category ?? "");
    setError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (editingId) {
      const existing = services.find((s) => s.id === editingId);
      // Moving a service to a different category sends it to the end of
      // that category's order; staying in the same category keeps its spot.
      let position = existing?.position ?? 0;
      if (existing && (existing.category ?? null) !== (category || null)) {
        const categoryItems = services.filter((s) => s.category === category);
        position =
          categoryItems.length > 0 ? Math.max(...categoryItems.map((s) => s.position ?? 0)) + 1 : 0;
      }

      const { error } = await supabase
        .from("services")
        .update({
          name,
          duration_minutes: Number(duration) || 30,
          price: price ? Number(price) : null,
          category: category || null,
          position,
        })
        .eq("id", editingId);

      if (error) {
        setError(error.message);
        return;
      }
    } else {
      // New services go to the end of their own category's order.
      const categoryItems = services.filter((s) => s.category === category);
      const nextPosition =
        categoryItems.length > 0 ? Math.max(...categoryItems.map((s) => s.position ?? 0)) + 1 : 0;

      const { error } = await supabase.from("services").insert({
        name,
        duration_minutes: Number(duration) || 30,
        price: price ? Number(price) : null,
        category: category || null,
        position: nextPosition,
      });

      if (error) {
        setError(error.message);
        return;
      }
    }

    closeForm();
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this service?")) return;
    const { error } = await supabase.from("services").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  // Services can only be reordered within their own category — a drag
  // can't carry one into a different category's group (see useDragReorder's
  // groupKey).
  async function handleReorder(newOrder: Service[], draggedId: string) {
    const dragged = newOrder.find((s) => s.id === draggedId);
    if (!dragged) return;

    const group = newOrder.filter((s) => (s.category ?? null) === (dragged.category ?? null));

    setError(null);
    const results = await Promise.all(
      group.map((s, index) => supabase.from("services").update({ position: index }).eq("id", s.id))
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      setError(failed.error.message);
      return;
    }

    // Apply the new positions to local state instead of calling load(): a
    // full reload flips `loading` back to true, which swaps this whole page
    // out for a one-line "Loading…" card and back again — collapsing the
    // page's height for a moment and, with it, the browser's scroll
    // position, which is what was yanking the view back to the top after
    // every reorder. The positions we just wrote are exactly what the
    // server now holds, so there's nothing a refetch would tell us that we
    // don't already know.
    const positionById = new Map(group.map((s, index) => [s.id, index]));
    setServices((prev) =>
      prev.map((s) => (positionById.has(s.id) ? { ...s, position: positionById.get(s.id)! } : s))
    );
  }

  const groupedCanonical = groupByCategory(services);
  const flatOrdered = groupedCanonical.flatMap((g) => g.items);

  const { draggingId, previewOrder, onHandlePointerDown, setRowRef } = useDragReorder(
    flatOrdered,
    handleReorder,
    (s) => s.category ?? ""
  );

  const searchTerm = search.trim().toLowerCase();
  const isFiltering = searchTerm.length > 0;

  const grouped = isFiltering
    ? groupByCategory(services.filter((s) => s.name.toLowerCase().includes(searchTerm)))
    : groupByCategory((previewOrder ?? flatOrdered).map((s, i) => ({ ...s, position: i })));

  return (
    <>
      <NavBar />
      <div className="page">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div className="field" style={{ flex: "1 1 220px", maxWidth: 320, marginBottom: 0 }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search services…"
            />
          </div>
          <button className="primary" onClick={openAddForm}>
            Add service
          </button>
        </div>
        <p style={{ color: "#666", fontSize: 14, marginTop: 8 }}>
          {isFiltering
            ? "Clear the search to drag and reorder services."
            : "Drag a service up or down to reorder it within its category. This is the order it appears in when booking an appointment."}
        </p>

        {formOpen && (
          <Modal title={editingId ? "Edit service" : "Add service"} onClose={closeForm}>
            <form onSubmit={handleSubmit}>
              <div className="field">
                <label>Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="field">
                <label>Category</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} required>
                  <option value="">— select —</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Duration (minutes)</label>
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Price</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </div>
              {error && <p className="error-text">{error}</p>}
              <div style={{ display: "flex", gap: 10 }}>
                <button type="submit" className="primary">
                  {editingId ? "Save" : "Add"}
                </button>
                <button type="button" onClick={closeForm}>
                  Cancel
                </button>
              </div>
            </form>
          </Modal>
        )}

        {loading ? (
          <div className="card">
            <p>Loading…</p>
          </div>
        ) : services.length === 0 ? (
          <div className="card">
            <p>No services added yet.</p>
          </div>
        ) : grouped.length === 0 ? (
          <div className="card">
            <p>No services match that search.</p>
          </div>
        ) : (
          grouped.map((group) => (
            <div key={group.category} className="card">
              <div style={{ marginBottom: 10 }}>
                <CategoryBadge category={group.category} />
              </div>
              <div className="service-drag-list">
                {group.items.map((s) => (
                  <div
                    key={s.id}
                    ref={(el) => setRowRef(s.id, el)}
                    className={`service-drag-row${draggingId === s.id ? " dragging" : ""}`}
                  >
                    {!isFiltering && (
                      <span
                        className="drag-handle"
                        title="Drag to reorder"
                        onPointerDown={(e) => onHandlePointerDown(e, s.id)}
                        onContextMenu={(e) => e.preventDefault()}
                      >
                        ⠿
                      </span>
                    )}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      {s.name} — {s.duration_minutes} min
                      {s.price != null ? ` — £${s.price}` : ""}
                    </span>
                    <button type="button" onClick={() => openEditForm(s)}>
                      Edit
                    </button>
                    <button type="button" onClick={() => handleDelete(s.id)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

export default function ServicesPage() {
  return (
    <AuthGuard>
      <AdminGuard>
        <ServicesPageInner />
      </AdminGuard>
    </AuthGuard>
  );
}
