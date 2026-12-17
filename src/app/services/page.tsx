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
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [duration, setDuration] = useState("30");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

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

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);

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

    setName("");
    setDuration("30");
    setPrice("");
    setCategory("");
    setAddOpen(false);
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

  const grouped = groupByCategory(services);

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
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1>Services</h1>
          <button className="primary" onClick={() => setAddOpen(true)}>
            Add service
          </button>
        </div>
        <p style={{ color: "#666", fontSize: 14, marginTop: -8 }}>
          Drag a service up or down to reorder it within its category. This is the order it
          appears in when booking an appointment.
        </p>

        {addOpen && (
          <Modal title="Add service" onClose={() => setAddOpen(false)}>
            <form onSubmit={handleAdd}>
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
                  Add
                </button>
                <button type="button" onClick={() => setAddOpen(false)}>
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
                    draggable
                    onDragStart={(e) => handleDragStart(e, s.id)}
                    onDragEnd={() => setDraggedId(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDrop(s.id);
                    }}
                  >
                    <span className="drag-handle" title="Drag to reorder">
                      ⠿
                    </span>
                    <span style={{ flex: 1 }}>
                      {s.name} — {s.duration_minutes} min
                      {s.price != null ? ` — £${s.price}` : ""}
                    </span>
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
