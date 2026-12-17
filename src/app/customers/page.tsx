"use client";

import { useEffect, useState, FormEvent } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import { supabase, Customer } from "@/lib/supabaseClient";

function CustomersPageInner() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("customers")
      .select("*")
      .order("first_name", { ascending: true });
    if (error) setError(error.message);
    else setCustomers(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const { error } = await supabase.from("customers").insert({
      first_name: firstName,
      last_name: lastName || null,
      email: email || null,
      phone: phone || null,
      notes: notes || null,
    });

    if (error) {
      setError(error.message);
      return;
    }

    setFirstName("");
    setLastName("");
    setEmail("");
    setPhone("");
    setNotes("");
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this customer?")) return;
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  return (
    <>
      <NavBar />
      <div className="page">
        <h1>Customers</h1>

        <form onSubmit={handleAdd} className="card">
          <h3 style={{ marginTop: 0 }}>Add customer</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div className="field">
              <label>First name</label>
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
            </div>
            <div className="field">
              <label>Last name</label>
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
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
            <label>Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          {error && <p className="error-text">{error}</p>}
          <button type="submit" className="primary">
            Add
          </button>
        </form>

        <div className="card">
          {loading ? (
            <p>Loading…</p>
          ) : customers.length === 0 ? (
            <p>No customers added yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>First Name</th>
                  <th>Last Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td>{c.first_name}</td>
                    <td>{c.last_name}</td>
                    <td>{c.email}</td>
                    <td>{c.phone}</td>
                    <td>
                      <button onClick={() => handleDelete(c.id)}>Remove</button>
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

export default function CustomersPage() {
  return (
    <AuthGuard>
      <CustomersPageInner />
    </AuthGuard>
  );
}
