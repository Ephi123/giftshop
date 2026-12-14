"use client";

import { useState } from "react";
import { readApiError } from "../components/form";
import { documentKinds, type AiIdCheck, type DocumentsStatus, type OwnerDocument } from "../lib/trust";

// An owner's business licence and national ID, shown to the admin in Admin → Shop owners and
// Admin → Services: a look at each, then accept them or send them back.

export const paperState: Record<DocumentsStatus, string> = {
  missing: "Papers not sent yet",
  waiting: "⏳ Papers waiting for you",
  approved: "✓ Papers checked",
  "not-approved": "✗ Papers sent back",
};

const idTypes: Record<AiIdCheck["documentType"], string> = {
  "fayda-national-id": "Fayda national ID", "kebele-id": "kebele ID", passport: "passport",
  "driving-licence": "driving licence", "other-id": "ID", "not-an-id": "not an ID",
};

/** What the AI thought of a national ID: an opinion beside the photo; the admin decides. */
function AiOpinion({ address, paper }: { address: string; paper: OwnerDocument }) {
  const [ai, setAi] = useState(paper.ai ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function ask() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(address, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aiCheck: true }) });
      if (!response.ok) throw new Error(await readApiError(response, "The AI couldn't check it. Try again."));
      setAi((await response.json() as { ai: AiIdCheck }).ai);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The AI couldn't check it. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const head = !ai ? "🤖 The AI hasn't looked at this ID yet."
    : ai.verdict === "looks-real" ? `✓ AI: looks like a real ${idTypes[ai.documentType]}`
    : ai.verdict === "doubtful" ? `⚠ AI: not sure this ${ai.documentType === "not-an-id" ? "is an ID" : idTypes[ai.documentType] + " is real"}`
    : ai.verdict === "not-an-id" ? "✗ AI: this doesn't look like an ID"
    : "🤖 The AI couldn't check this ID.";
  return (
    <div className={`ai-id-check verdict-${ai?.verdict || "none"}`}>
      <b>{busy ? "🤖 The AI is looking…" : head}</b>
      {ai && ai.verdict !== "unchecked" && (
        <>
          <span>Name on it: <b>{ai.nameOnDocument || "can't read it"}</b>{ai.nameMatches === "yes" ? " · matches the owner" : ai.nameMatches === "no" ? " · ✗ doesn't match the owner" : ""}</span>
          {ai.signs.length > 0 && <ul>{ai.signs.map((sign, index) => <li key={index}>{sign}</li>)}</ul>}
        </>
      )}
      <small>An opinion from Google&apos;s Gemini AI. It can be wrong: look at the ID yourself, and you decide.</small>
      <button type="button" className="text-button" disabled={busy} onClick={() => void ask()}>{ai ? "Check again" : "Ask the AI"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}

export type PapersOwner = { id: string; businessName: string; documentsStatus: DocumentsStatus; documents: OwnerDocument[] };

export function PapersCheck({ owner, base, sells, onDone }: {
  owner: PapersOwner;
  /** The owners' admin address, such as /api/admin/shop-owners. */
  base: string;
  /** What the owner sells: "products" or "services". */
  sells: "products" | "services";
  onDone: (message: string) => void;
}) {
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const address = `${base}/${owner.id}/documents`;

  async function answer(body: unknown, message: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(address, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readApiError(response, "The answer could not be saved."));
      onDone(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The answer could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shop-papers-check">
      <div className="shop-papers-files">
        {documentKinds.map((kind) => {
          const paper = owner.documents.find((document) => document.kind === kind.id);
          const link = `${address}?kind=${kind.id}`;
          return (
            <figure key={kind.id}>
              {!paper ? <div className="shop-paper-none">Not sent</div>
                : paper.contentType === "application/pdf"
                  ? <a className="shop-paper-pdf" href={link} target="_blank" rel="noreferrer">📄 Open the PDF ↗</a>
                  : <a href={link} target="_blank" rel="noreferrer"><img src={link} alt={kind.label} loading="lazy" /></a>}
              <figcaption><b>{kind.label}</b>{paper && <small>{paper.fileName} · {new Date(paper.uploadedAt).toLocaleDateString([], { dateStyle: "medium" })}</small>}</figcaption>
              {paper && kind.id === "national_id" && <AiOpinion key={paper.uploadedAt} address={address} paper={paper} />}
            </figure>
          );
        })}
      </div>
      {refusing ? (
        <form className="service-review-refuse" onSubmit={(event) => { event.preventDefault(); void answer({ note }, `${owner.businessName}'s papers were sent back; their ${sells} are off ${sells === "products" ? "sale" : "the shop"} until you accept new ones.`); }}>
          <label className="field-label">What's wrong? The owner sees this.
            <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={2} placeholder="e.g. The licence photo is blurry, and the name doesn't match the ID." />
          </label>
          <button type="submit" className="button button-dark" disabled={busy || note.trim().length < 5}>Send back</button>
          <button type="button" className="text-button" onClick={() => setRefusing(false)}>Cancel</button>
        </form>
      ) : (
        <div className="service-owner-actions">
          {owner.documentsStatus === "waiting" && (
            <button type="button" className="button button-dark" disabled={busy}
              onClick={() => void answer({ approve: true }, `${owner.businessName}'s papers are accepted. They can add ${sells} now, and their approved ones are on the shop.`)}>Accept papers ✓</button>
          )}
          {owner.documentsStatus !== "missing" && (
            <button type="button" className="button button-outline" disabled={busy} onClick={() => setRefusing(true)}>
              {owner.documentsStatus === "approved" ? "Ask for new papers…" : "Not accepted…"}
            </button>
          )}
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
