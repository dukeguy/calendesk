"use client";

import { useEffect, useState, FormEvent, ReactNode } from "react";
import AuthGuard from "@/components/AuthGuard";
import AdminGuard from "@/components/AdminGuard";
import NavBar from "@/components/NavBar";
import { supabase, Staff, StaffRole } from "@/lib/supabaseClient";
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

function StaffPageInner() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [role, setRole] = useState<StaffRole>("staff");
  const [error, setError] = useState<string | null>(null);
  const [editingUserIdFor, setEditingUserIdFor] = useState<string | null>(null);
  const [userIdDraft, setUserIdDraft] = useState("");

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("staff")
      .select("*")
      .order("position", { ascending: true });
    if (error) setError(error.message);
    else setStaff(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function openAddForm() {
    setEditingId(null);
    setFullName("");
    setEmail("");
    setPhone("");
    setPin("");
    setRole("staff");
    setError(null);
    setFormOpen(true);
  }

  function openEditForm(s: Staff) {
    setEditingId(s.id);
    setFullName(s.full_name);
    setEmail(s.email ?? "");
    setPhone(s.phone ?? "");
    setPin(s.pin ?? "");
    setRole(s.role);
    setError(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (pin && !/^[0-9]{4}$/.test(pin)) {
      setError("PIN must be exactly 4 digits.");
      return;
    }

    const payload = {
      full_name: fullName,
      email: email || null,
      phone: phone || null,
      pin: pin || null,
      role,
    };

    const { error } = editingId
      ? await supabase.from("staff").update(payload).eq("id", editingId)
      : // New staff go to the end of the drag-reorder list — and so to the
        // right of every other column in the Calendar's Day view.
        await supabase.from("staff").insert({ ...payload, position: staff.length });

    if (error) {
      setError(
        error.message.includes("staff_pin_unique")
          ? "That PIN is already used by another staff member."
          : error.message
      );
      return;
    }

    closeForm();
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this staff member?")) return;
    const { error } = await supabase.from("staff").delete().eq("id", id);
    if (error) setError(error.message);
    else load();
  }

  // This order is also what the Calendar reads: Day view's columns left to
  // right, Week view's rows top to bottom (see loadReferenceData there).
  async function handleReorder(newOrder: Staff[]) {
    setError(null);
    const results = await Promise.all(
      newOrder.map((s, index) => supabase.from("staff").update({ position: index }).eq("id", s.id))
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      setError(failed.error.message);
      return;
    }

    // Apply the new order to local state instead of calling load(): a full
    // reload flips `loading` back to true, which swaps this whole page out
    // for a one-line "Loading…" card and back again — collapsing the
    // page's height for a moment and, with it, the browser's scroll
    // position, which is what was yanking the view back to the top after
    // every reorder. The positions we just wrote are exactly what the
    // server now holds, so there's nothing a refetch would tell us that we
    // don't already know. Unlike the Services page, nothing here re-sorts
    // `staff` by `.position` before rendering — the array's own order IS
    // the display order — so this sets state to the dragged order itself
    // (with matching position numbers), not just patched position fields
    // on the old order.
    setStaff(newOrder.map((s, index) => ({ ...s, position: index })));
  }

  function startEditUserId(s: Staff) {
    setError(null);
    setEditingUserIdFor(s.id);
    setUserIdDraft(s.user_id ?? "");
  }

  function cancelEditUserId() {
    setEditingUserIdFor(null);
    setUserIdDraft("");
  }

  async function saveUserId(id: string) {
    const trimmed = userIdDraft.trim();
    if (trimmed && !UUID_RE.test(trimmed)) {
      setError("That doesn't look like a User UID — it should look like 8-4-4-4-12 characters.");
      return;
    }

    const { error } = await supabase
      .from("staff")
      .update({ user_id: trimmed || null })
      .eq("id", id);

    if (error) {
      setError(
        error.message.toLowerCase().includes("foreign key")
          ? "No login account with that User UID was found."
          : error.message.includes("staff_user_id_unique")
          ? "That login is already linked to another staff member."
          : error.message
      );
      return;
    }

    setError(null);
    cancelEditUserId();
    load();
  }

  const { draggingId, previewOrder, onHandlePointerDown, setRowRef } = useDragReorder(staff, handleReorder);
  const displayStaff = previewOrder ?? staff;

  return (
    <>
      <NavBar />
      <div className="page">
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center" }}>
          <button className="primary" onClick={openAddForm}>
            Add staff member
          </button>
        </div>
        <p style={{ color: "#666", fontSize: 14, marginTop: -8 }}>
          To link a staff member to their login: create their login the usual way in Supabase
          (Authentication → Users → Add user), open that user, copy their <strong>User UID</strong>,
          then paste it in the "Login" column below.
        </p>
        {error && (
          <p className="error-text" style={{ marginTop: 0 }}>
            {error}
          </p>
        )}

        {formOpen && (
          <Modal
            title={editingId ? "Edit staff member" : "Add staff member"}
            onClose={closeForm}
          >
            <form onSubmit={handleSave}>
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
              <div className="field">
                <label>Access level</label>
                <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
                  <option value="admin">Admin — full access</option>
                  <option value="staff">Staff — calendar + customers only</option>
                  <option value="kiosk">Kiosk — calendar + customers, PIN required to save</option>
                  <option value="none">None — no access (temporarily disabled)</option>
                </select>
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

        <div className="card">
          {loading ? (
            <p>Loading…</p>
          ) : staff.length === 0 ? (
            <p>No staff added yet.</p>
          ) : (
            <div className="table-scroll">
              <table>
              <thead>
                <tr>
                  <th title="Drag rows to reorder — this is also the order staff appear in on the Calendar">
                    Order
                  </th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Role</th>
                  <th>PIN</th>
                  <th>Login</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {displayStaff.map((s) => (
                  <tr
                    key={s.id}
                    ref={(el) => setRowRef(s.id, el)}
                    className={draggingId === s.id ? "staff-drag-row dragging" : "staff-drag-row"}
                  >
                    <td>
                      <span
                        className="drag-handle"
                        title="Drag to reorder"
                        onPointerDown={(e) => onHandlePointerDown(e, s.id)}
                        onContextMenu={(e) => e.preventDefault()}
                      >
                        ⠿
                      </span>
                    </td>
                    <td>{s.full_name}</td>
                    <td>{s.email}</td>
                    <td>{s.phone}</td>
                    <td style={{ textTransform: "capitalize" }}>{s.role}</td>
                    <td>{s.pin ?? "—"}</td>
                    <td>
                      {editingUserIdFor === s.id ? (
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <input
                            value={userIdDraft}
                            onChange={(e) => setUserIdDraft(e.target.value)}
                            placeholder="Paste User UID…"
                            style={{ width: 200, fontSize: 12 }}
                          />
                          <button type="button" onClick={() => saveUserId(s.id)}>
                            Save
                          </button>
                          <button type="button" onClick={cancelEditUserId}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <span style={{ fontSize: 12, color: s.user_id ? "#1a1a1a" : "#999" }}>
                            {s.user_id ? `${s.user_id.slice(0, 8)}…` : "Not linked"}
                          </span>
                          <button type="button" onClick={() => startEditUserId(s)}>
                            {s.user_id ? "Change" : "Link"}
                          </button>
                        </div>
                      )}
                    </td>
                    <td style={{ display: "flex", gap: 6 }}>
                      <button type="button" onClick={() => openEditForm(s)}>
                        Edit
                      </button>
                      <button type="button" onClick={() => handleDelete(s.id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default function StaffPage() {
  return (
    <AuthGuard>
      <AdminGuard>
        <StaffPageInner />
      </AdminGuard>
    </AuthGuard>
  );
}
