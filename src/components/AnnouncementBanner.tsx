"use client";

import { useEffect, useState } from "react";
import { supabase, AnnouncementSeverity } from "@/lib/supabaseClient";

const SEVERITY_STYLES: Record<AnnouncementSeverity, { background: string; color: string }> = {
  info: { background: "#2563eb", color: "#ffffff" },
  warning: { background: "#f59e0b", color: "#1a1a1a" },
  urgent: { background: "#dc2626", color: "#ffffff" },
};

const POLL_INTERVAL_MS = 60_000;
const DISMISS_KEY_PREFIX = "calendesk_announcement_dismissed_";

/**
 * A scrolling banner across the very top of the app, set from the Admin
 * page's "Announcement banner" panel. Rendered once in the root layout, so
 * it shows on every page without each page needing to add it.
 *
 * Polls every minute rather than using Supabase Realtime — simple, no
 * subscription to keep alive, and a staff member seeing an urgent notice up
 * to a minute late is an acceptable trade for a tool this size.
 */
export default function AnnouncementBanner() {
  const [message, setMessage] = useState("");
  const [severity, setSeverity] = useState<AnnouncementSeverity>("info");
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  async function load() {
    const { data } = await supabase
      .from("app_announcement")
      .select("message, enabled, severity, updated_at")
      .eq("id", 1)
      .maybeSingle();

    if (!data || !data.enabled || !data.message.trim()) {
      setVisible(false);
      return;
    }

    const dismissKey = `${DISMISS_KEY_PREFIX}${data.updated_at}`;
    const alreadyDismissed =
      typeof window !== "undefined" && window.sessionStorage.getItem(dismissKey) === "1";

    setMessage(data.message);
    setSeverity(data.severity);
    setDismissed(alreadyDismissed);
    setVisible(true);
    // Remember this banner's key so dismissing it only hides *this* message —
    // a new one posted later (different updated_at) shows again regardless.
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("calendesk_announcement_current_key", dismissKey);
    }
  }

  useEffect(() => {
    load();
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  function handleDismiss() {
    if (typeof window !== "undefined") {
      const key = window.sessionStorage.getItem("calendesk_announcement_current_key");
      if (key) window.sessionStorage.setItem(key, "1");
    }
    setDismissed(true);
  }

  if (!visible || dismissed) return null;

  const style = SEVERITY_STYLES[severity];

  return (
    <div
      className="announcement-banner"
      style={{ background: style.background, color: style.color }}
    >
      <div className="announcement-banner-track">
        <span className="announcement-banner-text">{message}</span>
        <span className="announcement-banner-text" aria-hidden="true">
          {message}
        </span>
      </div>
      <button
        type="button"
        className="announcement-banner-close"
        style={{ color: style.color }}
        onClick={handleDismiss}
        aria-label="Dismiss"
      >
        ×
      </button>
    </div>
  );
}
