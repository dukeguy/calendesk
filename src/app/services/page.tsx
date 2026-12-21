"use client";

import { useEffect, useState, FormEvent, DragEvent, ReactNode } from "react";
import AuthGuard from "@/components/AuthGuard";
import AdminGuard from "@/components/AdminGuard";
import NavBar from "@/components/NavBar";
import { supabase, Service } from "@/lib/supabaseClient";
import { CATEGORIES, groupByCategory } from "@/lib/categories";
import CategoryBadge from "@/components/CategoryBadge";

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
  const [draggedId, setDraggedId] = useState<string | null>(null);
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

  function handleDragStart(e: DragEvent, id: string) {
    // Explicitly set drag data — without this, some browsers don't treat
    // the gesture as a proper element drag and fall back to things like
    // native text-selection dragging, which is what was causing the page
    // to jump around while reordering.
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
    setDraggedId(id);
  }

  async function handleDrop(targetId: string) {
    const sourceId = draggedId;
    setDraggedId(null);
    if (!sourceId || sourceId === targetId) return;

    const dragged = services.find((s) => s.id === sourceId);
    const target = services.find((s) => s.id === targetId);
    if (!dragged || !target) return;

    // Services can only be reordered within their own category.
    if ((dragged.category ?? null) !== (target.category ?? null)) return;

    const group = services
      .filter((s) => (s.category ?? null) === (dragged.category ?? null))
      .sort((a, b) => a.position - b.position);

    const fromIndex = group.findIndex((s) => s.id === sourceId);
    const toIndex = group.findIndex((s) => s.id === targetId);
    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...group];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    setError(null);
    const results = await Promise.all(
      reordered.map((s, index) => supabase.from("services").update({ position: index }).eq("id", s.id))
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      setError(failed.error.message);
      return;
    }

    load();
  }

  const searchTerm = search.trim().toLowerCase();
  const filteredServices = searchTerm
    ? services.filter((s) => s.name.toLowerCase().includes(searchTerm))
    : services;
  const grouped = groupByCategory(filteredServices);
  const isFiltering = searchTerm.length > 0;

  return (
    <>
      <NavBar />
      <div
        className="page"
        // Safety net: without this, dropping slightly outside a row's exact
        // bounds falls through to the browser's default drag-and-drop
        // handling, which can scroll/jump the page around.
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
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
                    className={`service-drag-row${draggedId === s.id ? " dragging" : ""}`}
                    draggable={!isFiltering}
                    onDragStart={(e) => handleDragStart(e, s.id)}
                    onDragEnd={() => setDraggedId(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDrop(s.id);
                    }}
                  >
                    {!isFiltering && (
                      <span className="drag-handle" title="Drag to reorder">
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
