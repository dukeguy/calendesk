"use client";

import { useEffect, useState, FormEvent } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import { supabase, Service } from "@/lib/supabaseClient";
import { CATEGORIES } from "@/lib/categories";
import CategoryBadge from "@/components/CategoryBadge";

function ServicesPageInner() {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [duration, setDuration] = useState("30");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);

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

    const nextPosition =
      services.length > 0 ? Math.max(...services.map((s) => s.position ?? 0)) + 1 : 0;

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
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this service?")) return;
    const { error } = await supabase.from("services").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= services.length) return;

    const a = services[index];
    const b = services[target];

    // Swap their stored positions, then reload so the list (and every
    // booking screen, which displays services in this same order) reflects it.
    const [{ error: errA }, { error: errB }] = await Promise.all([
      supabase.from("services").update({ position: b.position }).eq("id", a.id),
      supabase.from("services").update({ position: a.position }).eq("id", b.id),
    ]);

    if (errA || errB) {
      setError((errA ?? errB)!.message);
      return;
    }

    load();
  }

  return (
    <>
      <NavBar />
      <div className="page">
        <h1>Services</h1>
        <p style={{ color: "#666", fontSize: 14, marginTop: -8 }}>
          The order below is the order services appear in when booking an appointment.
        </p>

        <form onSubmit={handleAdd} className="card">
          <h3 style={{ marginTop: 0 }}>Add service</h3>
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
          <button type="submit" className="primary">
            Add
          </button>
        </form>

        <div className="card">
          {loading ? (
            <p>Loading…</p>
          ) : services.length === 0 ? (
            <p>No services added yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th style={{ width: 70 }}>Order</th>
                  <th>Name</th>
                  <th>Category</th>
                  <th>Duration</th>
                  <th>Price</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {services.map((s, index) => (
                  <tr key={s.id}>
                    <td>
                      <div style={{ display: "flex", gap: 4 }}>
                        <button
                          onClick={() => handleMove(index, -1)}
                          disabled={index === 0}
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          onClick={() => handleMove(index, 1)}
                          disabled={index === services.length - 1}
                          title="Move down"
                        >
                          ↓
                        </button>
                      </div>
                    </td>
                    <td>{s.name}</td>
                    <td>
                      <CategoryBadge category={s.category} />
                    </td>
                    <td>{s.duration_minutes} min</td>
                    <td>{s.price != null ? `£${s.price}` : "—"}</td>
                    <td>
                      <button onClick={() => handleDelete(s.id)}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

export default function ServicesPage() {
  return (
    <AuthGuard>
      <ServicesPageInner />
    </AuthGuard>
  );
}
