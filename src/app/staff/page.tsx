"use client";

import { useEffect, useState, FormEvent } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import { supabase, Staff } from "@/lib/supabaseClient";

function StaffPageInner() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("staff")
      .select("*")
      .order("full_name", { ascending: true });
    if (error) setError(error.message);
    else setStaff(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (pin && !/^[0-9]{4}$/.test(pin)) {
      setError("PIN must be exactly 4 digits.");
      return;
    }

    const { error } = await supabase.from("staff").insert({
      full_name: fullName,
      email: email || null,
      phone: phone || null,
      pin: pin || null,
    });

    if (error) {
      setError(
        error.message.includes("staff_pin_unique")
          ? "That PIN is already used by another staff member."
          : error.message
      );
      return;
    }

    setFullName("");
    setEmail("");
    setPhone("");
    setPin("");
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this staff member?")) return;
    const { error } = await supabase.from("staff").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  return (
    <>
      <NavBar />
      <div className="page">
        <h1>Staff</h1>

        <form onSubmit={handleAdd} className="card">
          <h3 style={{ marginTop: 0 }}>Add staff member</h3>
          <div className="field">
            <label>Full name</label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </div>
          <div className="field">
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Phone</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="field">
            <label>PIN (4 digits)</label>
            <input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              placeholder="e.g. 1234"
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
          ) : staff.length === 0 ? (
            <p>No staff added yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>PIN</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {staff.map((s) => (
                  <tr key={s.id}>
                    <td>{s.full_name}</td>
                    <td>{s.email}</td>
                    <td>{s.phone}</td>
                    <td>{s.pin ?? "—"}</td>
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

export default function StaffPage() {
  return (
    <AuthGuard>
      <StaffPageInner />
    </AuthGuard>
  );
}
