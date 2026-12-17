"use client";

import { useEffect, useState, FormEvent, ReactNode } from "react";
import AuthGuard from "@/components/AuthGuard";
import NavBar from "@/components/NavBar";
import PinConfirmModal from "@/components/PinConfirmModal";
import { supabase, Customer, Staff } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";
import { logKioskAction } from "@/lib/logKioskAction";

const PAGE_SIZE = 50;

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

function CustomersPageInner() {
  const { isAdmin, isKiosk } = useCurrentStaff();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);

  // Debounce the search box so we're not re-querying on every keystroke, and
  // jump back to page 1 whenever the search term actually changes.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  async function load() {
    setLoading(true);

    let query = supabase.from("customers").select("*", { count: "exact" });

    if (search) {
      // Over 3,000 customers is too many to filter client-side, so this is
      // matched in the database instead.
      const esc = (s: string) => `%${s.replace(/[%_]/g, "\\$&")}%`;
      const term = esc(search);

      // Plain per-field matching alone misses a full-name search like
      // "Jane Smith" — neither first_name nor last_name holds that whole
      // string on its own. Also check first+last (either order) across the
      // search's two words, so a full-name search actually finds them.
      const orParts = [
        `first_name.ilike.${term}`,
        `last_name.ilike.${term}`,
        `email.ilike.${term}`,
        `phone.ilike.${term}`,
      ];
      const words = search.split(/\s+/).filter(Boolean);
      if (words.length > 1) {
        const first = esc(words[0]);
        const rest = esc(words.slice(1).join(" "));
        orParts.push(`and(first_name.ilike.${first},last_name.ilike.${rest})`);
        orParts.push(`and(first_name.ilike.${rest},last_name.ilike.${first})`);
      }

      query = query.or(orParts.join(","));
    }

    const from = page * PAGE_SIZE;
    const { data, error, count } = await query
      .order("first_name", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) setError(error.message);
    else {
      setCustomers(data ?? []);
      setTotalCount(count ?? 0);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search]);

  function openAddForm() {
    setEditingId(null);
    setFirstName("");
    setLastName("");
    setEmail("");
    setPhone("");
    setNotes("");
    setError(null);
    setFormOpen(true);
  }

  function openEditForm(c: Customer) {
    setEditingId(c.id);
    setFirstName(c.first_name);
    setLastName(c.last_name ?? "");
    setEmail(c.email ?? "");
    setPhone(c.phone ?? "");
    setNotes(c.notes ?? "");
    setError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    // A kiosk device has no personal login — a real staff member must
    // confirm this save with their own PIN before it happens.
    if (isKiosk) {
      setPinOpen(true);
      return;
    }

    performSave();
  }

  async function performSave(confirmedBy?: Staff) {
    setPinOpen(false);

    const payload = {
      first_name: firstName,
      last_name: lastName || null,
      email: email || null,
      phone: phone || null,
      notes: notes || null,
    };

    const { data, error } = editingId
      ? await supabase.from("customers").update(payload).eq("id", editingId).select("id").single()
      : await supabase.from("customers").insert(payload).select("id").single();

    if (error) {
      setError(error.message);
      return;
    }

    if (confirmedBy) {
      await logKioskAction({
        staffId: confirmedBy.id,
        action: editingId ? "customer_update" : "customer_create",
        recordId: data?.id,
      });
    }

    closeForm();
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this customer?")) return;
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalCount, (page + 1) * PAGE_SIZE);

  return (
    <>
      <NavBar />
      <div className="page">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1>Customers</h1>
          <button className="primary" onClick={openAddForm}>
            Add customer
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}

        <div className="field" style={{ maxWidth: 360 }}>
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name, email or phone…"
          />
        </div>

        {formOpen && (
          <Modal title={editingId ? "Edit customer" : "Add customer"} onClose={closeForm}>
            <form onSubmit={handleSubmit}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div className="field">
                  <label>First name</label>
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                  />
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
              <div style={{ display: "flex", gap: 10 }}>
                <button type="submit" className="primary">
                  {editingId ? "Save changes" : "Add"}
                </button>
                <button type="button" onClick={closeForm}>
                  Cancel
                </button>
              </div>
            </form>
          </Modal>
        )}

        {pinOpen && (
          <PinConfirmModal
            onConfirm={(staff) => performSave(staff)}
            onCancel={() => setPinOpen(false)}
          />
        )}

        <div className="card">
          {loading ? (
            <p>Loading…</p>
          ) : customers.length === 0 ? (
            <p>{search ? "No customers match that search." : "No customers added yet."}</p>
          ) : (
            <>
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
                      <td style={{ display: "flex", gap: 6 }}>
                        <button type="button" onClick={() => openEditForm(c)}>
                          Edit
                        </button>
                        {isAdmin && (
                          <button type="button" onClick={() => handleDelete(c.id)}>
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: 12,
                  fontSize: 14,
                  color: "#666",
                }}
              >
                <span>
                  {rangeStart}–{rangeEnd} of {totalCount}
                </span>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0}
                  >
                    Previous
                  </button>
                  <span>
                    Page {page + 1} of {pageCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                    disabled={page + 1 >= pageCount}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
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
