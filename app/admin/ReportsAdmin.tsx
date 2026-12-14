"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { reasonLabel, trustLimits, type AdminReport, type ReportAction } from "../lib/trust";

// Admin → Reports: what customers reported about shop owners and service owners. The admin
// answers each one: no action, a warning, taking what was reported off the shop, or turning
// the owner off. The customer is told the answer; the owner is told unless there's no action.

const actionChoices: { id: ReportAction; label: string; hint: string }[] = [
  { id: "none", label: "No action needed", hint: "Only the customer gets your answer." },
  { id: "warned", label: "Warn the owner", hint: "The owner gets your note as a warning." },
  { id: "hidden", label: "Take it off the shop", hint: "Hides the reported products or service; the owner is told." },
  { id: "suspended", label: "Turn the owner off", hint: "All their products or services come off the shop and they can't use their page until you turn them on again." },
];
const actionDone: Record<ReportAction, string> = {
  none: "No action", warned: "Owner warned", hidden: "Taken off the shop", suspended: "Owner turned off",
};

function ReportCard({ report, onDone }: { report: AdminReport; onDone: (message: string) => void }) {
  const [action, setAction] = useState<ReportAction | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const owner = report.owner;

  async function answer(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!action) return setError("Choose what to do.");
    if (note.trim().length < trustLimits.note.min) return setError("Write what you did, for the customer (5–500 characters).");
    if (action === "suspended" && !window.confirm(`Turn off ${owner.businessName}? Customers stop seeing everything they sell.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/reports/${report.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, note }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The answer could not be saved."));
      onDone(`Report on ${owner.businessName} answered: ${actionDone[action].toLowerCase()}. The customer was told.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The answer could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`report-card${report.status === "open" ? " open" : ""}`}>
      <header>
        <p className="eyebrow">{owner.kind === "shop" ? "Shop owner" : "Service owner"} · {new Date(report.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
        <h3>{owner.businessName} <small>{reasonLabel(report.reason)}</small></h3>
      </header>
      <blockquote>{report.details}</blockquote>
      <dl className="report-facts">
        <div><dt>Order</dt><dd>{report.order.number} · {new Date(report.order.placedAt).toLocaleDateString([], { dateStyle: "medium" })} · {report.order.status}{report.order.about.length ? ` · ${report.order.about.join(", ")}` : ""}</dd></div>
        <div><dt>From</dt><dd>{report.reporter.name || "A customer"}{report.reporter.phone ? <> · <a href={`tel:${report.reporter.phone}`}>{report.reporter.phone}</a></> : ""}</dd></div>
        <div><dt>Owner</dt><dd>{owner.name}{owner.phone ? <> · <a href={`tel:${owner.phone}`}>{owner.phone}</a></> : ""} · {owner.active ? "active" : "turned off"}</dd></div>
        <div><dt>Their record</dt><dd>{owner.reports} report{owner.reports === 1 ? "" : "s"} in all{owner.openReports > 1 ? `, ${owner.openReports} open` : ""} · {owner.rating ? `★ ${owner.rating.average.toFixed(1)} from ${owner.rating.count} rating${owner.rating.count === 1 ? "" : "s"}` : "no ratings yet"}</dd></div>
      </dl>
      {report.status === "closed" ? (
        <p className="report-answer"><b>{report.action ? actionDone[report.action] : "Answered"}</b>{report.decidedAt ? ` · ${new Date(report.decidedAt).toLocaleDateString([], { dateStyle: "medium" })}` : ""} · “{report.adminNote}”</p>
      ) : (
        <form className="report-decide" onSubmit={(event) => void answer(event)} noValidate>
          <fieldset>
            <legend>What do you do?</legend>
            {actionChoices.map((choice) => (
              <label key={choice.id} className={action === choice.id ? "selected" : ""}>
                <input type="radio" name={`action-${report.id}`} value={choice.id} checked={action === choice.id} onChange={() => { setAction(choice.id); setError(""); }} />
                <span><b>{choice.label}</b><small>{choice.hint}</small></span>
              </label>
            ))}
          </fieldset>
          <label className="field-label">Your answer
            <textarea value={note} onChange={(event) => { setNote(event.target.value); setError(""); }} maxLength={trustLimits.note.max} rows={3}
              placeholder="e.g. We called the owner; they will replace the broken item this week." />
            <small>The customer sees this{action && action !== "none" ? ", and so does the owner" : ""}.</small>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="button button-dark" disabled={busy}>{busy ? "Saving…" : "Send answer"}</button>
        </form>
      )}
    </article>
  );
}

export default function ReportsAdmin({ onCount }: { onCount?: (open: number) => void }) {
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [show, setShow] = useState<"open" | "all">("open");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const response = await fetch("/api/admin/reports", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "Reports could not be loaded."));
    const rows = await response.json() as AdminReport[];
    setReports(rows);
    onCount?.(rows.filter((report) => report.status === "open").length);
  }
  useEffect(() => { void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Reports could not be loaded.")); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (reports || []).filter((report) => report.status === "open");
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (show === "open" ? open : reports || []).filter((report) => {
    const text = [report.owner.businessName, report.owner.name, report.owner.phone, report.reporter.name, report.order.number, report.details, reasonLabel(report.reason)].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });

  return (
    <div className="admin-delivery-people reports-admin">
      <section className="service-fee-box reports-intro">
        <div>
          <p className="eyebrow">Reports · {open.length} open</p>
          <h2>What customers reported</h2>
          <small>Customers can report a shop owner or service owner they bought from. Call them if you need to, then answer: the customer is told what you did.</small>
        </div>
      </section>
      {error && <p className="form-error form-error-banner" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      <div className="admin-search" role="search">
        <div className="order-filter" role="group" aria-label="Which reports">
          <button type="button" className={show === "open" ? "selected" : ""} aria-pressed={show === "open"} onClick={() => setShow("open")}>Open <span>{open.length}</span></button>
          <button type="button" className={show === "all" ? "selected" : ""} aria-pressed={show === "all"} onClick={() => setShow("all")}>All <span>{reports?.length ?? 0}</span></button>
        </div>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by business, person, order or words" aria-label="Search reports" />
      </div>
      {reports === null ? !error && <p>Loading…</p> : shown.length === 0 ? (
        <div className="orders-empty"><h3>{show === "open" ? "No open reports." : "No reports yet."}</h3><p>When a customer reports a seller, it shows here.</p></div>
      ) : shown.map((report) => (
        <ReportCard key={report.id} report={report} onDone={(message) => { setNotice(message); void load().catch(() => undefined); }} />
      ))}
    </div>
  );
}
