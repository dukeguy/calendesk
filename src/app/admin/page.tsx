"use client";

import { useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import AdminGuard from "@/components/AdminGuard";
import NavBar from "@/components/NavBar";
import { supabase, customerFullName } from "@/lib/supabaseClient";

type ExportRow = {
  start_time: string;
  staff: { full_name: string } | null;
  customers: { first_name: string; last_name: string | null } | null;
  appointment_services: {
    position: number | null;
    services: { name: string; price: number | null } | null;
  }[];
};

/** "DD/MM/YYYY HH:MM", local time — matches the rest of the app's en-GB
 * date formatting. */
function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${date} ${time}`;
}

/** Wraps a CSV field in quotes (doubling any internal quotes) whenever it
 * contains a comma, quote or newline — otherwise leaves it bare. */
function csvField(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function AdminExportPageInner() {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastExportCount, setLastExportCount] = useState<number | null>(null);

  async function handleExport() {
    setError(null);
    setLastExportCount(null);

    if (!fromDate || !toDate) {
      setError("Pick both a from and a to date.");
      return;
    }
    // Both dates are local calendar days — query from the start of fromDate
    // up to (but not including) the start of the day *after* toDate, so the
    // whole of toDate itself is included.
    const from = new Date(`${fromDate}T00:00`);
    const to = new Date(`${toDate}T00:00`);
    to.setDate(to.getDate() + 1);
    if (to <= from) {
      setError("The to date must be on or after the from date.");
      return;
    }

    setExporting(true);
    try {
      const { data, error: queryError } = await supabase
        .from("appointments")
        .select(
          "start_time, staff:staff_id(full_name), customers:customer_id(first_name,last_name), appointment_services(position, services:service_id(name,price))"
        )
        .gte("start_time", from.toISOString())
        .lt("start_time", to.toISOString())
        .order("start_time", { ascending: true });

      if (queryError) {
        setError(queryError.message);
        return;
      }

      const rows = (data ?? []) as unknown as ExportRow[];

      if (rows.length === 0) {
        setError("No appointments found in that date range.");
        return;
      }

      // One CSV line per (appointment, service) pair, so "Service" and
      // "Price" each hold a single value — an appointment with several
      // services repeats its date/time/client/staff across several lines.
      // An appointment with no services at all still gets one line, with
      // both of those columns left blank.
      const lines = [["Date/Time", "Client", "Staff", "Service", "Price"].map(csvField).join(",")];
      let lineCount = 0;

      for (const row of rows) {
        const when = formatDateTime(row.start_time);
        const client = row.customers ? customerFullName(row.customers) : "";
        const staffName = row.staff?.full_name ?? "";
        const links = [...(row.appointment_services ?? [])].sort(
          (a, b) => (a.position ?? 0) - (b.position ?? 0)
        );

        if (links.length === 0) {
          lines.push([when, client, staffName, "", ""].map(csvField).join(","));
          lineCount++;
          continue;
        }

        for (const link of links) {
          const serviceName = link.services?.name ?? "";
          const price = link.services?.price != null ? link.services.price.toFixed(2) : "";
          lines.push([when, client, staffName, serviceName, price].map(csvField).join(","));
          lineCount++;
        }
      }

      const csv = lines.join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `calendesk-appointments_${fromDate}_to_${toDate}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setLastExportCount(lineCount);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <NavBar />
      <div className="page" style={{ maxWidth: 700 }}>
        <h1>Admin</h1>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Export appointments</h2>
          <p style={{ color: "#666", marginTop: -8 }}>
            Downloads a CSV of every appointment in the chosen date range, one row per service
            booked — date/time, client, staff, service and price.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleExport();
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, maxWidth: 420 }}>
              <div className="field">
                <label>From date</label>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="field">
                <label>To date</label>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
            </div>

            {error && <p style={{ color: "#b91c1c" }}>{error}</p>}
            {lastExportCount != null && (
              <p style={{ color: "#166534" }}>
                Downloaded {lastExportCount} row{lastExportCount === 1 ? "" : "s"}.
              </p>
            )}

            <button
              type="submit"
              className="primary"
              disabled={exporting || !fromDate || !toDate}
              style={{ marginTop: 8 }}
            >
              {exporting ? "Exporting…" : "Export CSV"}
            </button>
          </form>
        </div>
      </div>
    </>
  );
}

export default function AdminExportPage() {
  return (
    <AuthGuard>
      <AdminGuard>
        <AdminExportPageInner />
      </AdminGuard>
    </AuthGuard>
  );
}
