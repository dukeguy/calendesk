"use client";

import { FormEvent, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase, FeedbackCategory } from "@/lib/supabaseClient";
import { useCurrentStaff } from "@/lib/useCurrentStaff";

const CATEGORY_OPTIONS: { value: FeedbackCategory; label: string }[] = [
  { value: "bug", label: "Something's broken" },
  { value: "idea", label: "An idea/suggestion" },
  { value: "other", label: "Something else" },
];

/**
 * A small "Feedback" link in the nav bar, open on every page, so beta
 * testers can flag a bug or suggest something without leaving the app.
 * Submissions land in the `feedback` table and are reviewed on the Admin
 * page (see FeedbackPanel there).
 */
export default function FeedbackButton() {
  const pathname = usePathname();
  const { staff } = useCurrentStaff();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  function openModal() {
    setCategory("bug");
    setMessage("");
    setError(null);
    setSent(false);
    setOpen(true);
  }

  function close() {
    setOpen(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!message.trim()) {
      setError("Please write a quick description.");
      return;
    }

    setSubmitting(true);
    const { error: insertError } = await supabase.from("feedback").insert({
      staff_id: staff?.id ?? null,
      message: message.trim(),
      category,
      page: pathname,
    });
    setSubmitting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setSent(true);
    setMessage("");
  }

  return (
    <>
      <button type="button" className="navbar-feedback-btn" onClick={openModal}>
        Feedback
      </button>

      {open && (
        <div className="modal-backdrop" onClick={close}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ width: 380 }}>
            <div className="modal-header">
              <h3 style={{ margin: 0 }}>Send feedback</h3>
              <button type="button" className="modal-close" onClick={close} aria-label="Close">
                ×
              </button>
            </div>

            {sent ? (
              <>
                <p style={{ color: "#166534" }}>Thanks — that's been sent through.</p>
                <button type="button" onClick={close}>
                  Close
                </button>
              </>
            ) : (
              <form onSubmit={handleSubmit}>
                <div className="field">
                  <label>What's this about?</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Details</label>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={4}
                    placeholder="What happened, or what would help?"
                    autoFocus
                  />
                </div>
                {error && <p className="error-text">{error}</p>}
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="primary" disabled={submitting}>
                    {submitting ? "Sending…" : "Send"}
                  </button>
                  <button type="button" onClick={close}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
