"use client";

import { type ChangeEvent, useCallback, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { canAdmin } from "../lib/adminAccess";
import { checkTransactionRef } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";
import { compressImage } from "./uploadPicture";

// Admin → Withdrawals: shop owners' and service owners' withdrawals in one place (dealers' are in Admin → Dealers). Marking one sent needs the
// transaction number and the bill (a photo or PDF of the transfer receipt); that is when the
// amount leaves the owner's balance. Not sending it frees it to ask for again.

type Kind = "shop" | "service" | "dealer";

type Withdrawal = {
  kind: Kind;
  id: string; amount: number; method: string; account: string; accountName: string | null; status: "requested" | "paid" | "rejected"; note: string | null;
  transactionRef: string | null; hasReceipt: boolean;
  requestedAt: string; decidedAt: string | null; businessName: string; ownerName: string; ownerPhone: string | null;
  /** For one waiting to be sent: the owner's balance now. */
  balance?: number;
};

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error("The file could not be read. Choose it again."));
  reader.readAsDataURL(file);
});

function WithdrawalRow({ item, onDone }: { item: Withdrawal; onDone: (message: string) => void }) {
  const [mode, setMode] = useState<"" | "sent" | "refuse">("");
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [bill, setBill] = useState<{ fileName: string; data: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function chooseBill(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      if (file.type === "application/pdf") {
        if (file.size > 3_000_000) throw new Error("The PDF is too large: send one under 3 MB, or a photo instead.");
        setBill({ fileName: file.name, data: await readAsDataUrl(file) });
      } else if (file.type.startsWith("image/")) {
        setBill({ fileName: file.name, data: await compressImage(file) });
      } else throw new Error("Send a photo (JPEG, PNG…) or a PDF.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The file could not be read. Choose it again.");
    }
  }

  async function send(body: Record<string, unknown>, done: string) {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/withdrawals/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readApiError(response, "The withdrawal could not be saved."));
      onDone(done);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The withdrawal could not be saved.");
      setBusy(false);
    }
  }

  const ref = checkTransactionRef(reference);
  return (
    <li className="shop-withdrawal">
      <span>
        <b>{formatPrice(item.amount)} → {item.businessName} <span className="withdrawal-kind">{item.kind === "shop" ? "Shop" : item.kind === "service" ? "Service" : "Dealer"}</span></b>
        <small>{item.method} · <b>{item.account}</b>{item.accountName && <> · name on the account <b>{item.accountName}</b></>} · owner {item.ownerName}{item.ownerPhone ? ` · ${item.ownerPhone}` : ""} · asked {new Date(item.requestedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small>
        {item.status === "requested" && item.balance !== undefined && (
          <small className="withdrawal-balance">Their balance now <b>{formatPrice(item.balance)}</b> → after sending <b>{formatPrice(Math.round((item.balance - item.amount) * 100) / 100)}</b></small>
        )}
        {item.status !== "requested" && (
          <small>{item.status === "paid" ? "✓ Sent" : "✗ Not sent"}{item.decidedAt ? ` ${new Date(item.decidedAt).toLocaleDateString([], { dateStyle: "medium" })}` : ""}
            {item.transactionRef && <> · transaction <b>{item.transactionRef}</b></>}
            {item.hasReceipt && <> · <a href={`/api/admin/withdrawals/${item.id}/receipt`} target="_blank" rel="noreferrer">bill ↗</a></>}
            {item.note ? ` · ${item.note}` : ""}</small>
        )}
        {mode === "sent" && (
          <form className="withdrawal-sent-form" onSubmit={(event) => {
            event.preventDefault();
            void send({ paid: true, transactionRef: reference, receipt: bill, note },
              `Marked as sent: ${formatPrice(item.amount)} to ${item.businessName}, transaction ${ref}. They see the number and the bill.`);
          }}>
            <p>Send {formatPrice(item.amount)} to <b>{item.method} {item.account}</b>{item.accountName && <> (<b>{item.accountName}</b>; check that the bank shows this name)</>} first, then fill this in. The owner sees both.</p>
            <label className="field-label">Transaction number
              <input value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} placeholder="e.g. FT24123ABC45 or 8DC4X2K1LM" autoComplete="off" />
            </label>
            <div className="field-label">The bill (receipt)
              <label className={`button ${bill ? "button-outline" : "button-dark"} shop-paper-pick`}>
                {bill ? `📎 ${bill.fileName} · change` : "Choose a photo or PDF"}
                <input type="file" accept="image/*,application/pdf" onChange={(event) => void chooseBill(event)} />
              </label>
              {bill && bill.data.startsWith("data:image/") && <img className="withdrawal-bill-preview" src={bill.data} alt="The bill" />}
            </div>
            <label className="field-label">Note for the owner (optional)
              <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
            </label>
            <div>
              <button type="submit" className="button button-dark" disabled={busy || !ref || !bill}>{busy ? "Saving…" : "Save: money sent ✓"}</button>
              <button type="button" className="text-button" onClick={() => setMode("")}>Cancel</button>
            </div>
            {!ref && reference.trim() && <small className="form-error">Use the number on the receipt: 4–60 letters and digits.</small>}
          </form>
        )}
        {mode === "refuse" && (
          <form className="service-review-refuse" onSubmit={(event) => { event.preventDefault(); void send({ paid: false, note }, `Not sent: ${item.businessName} can ask for the ${formatPrice(item.amount)} again.`); }}>
            <label className="field-label">Why wasn&apos;t it sent?<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} placeholder="e.g. The account number is wrong." /></label>
            <div><button type="submit" className="button button-dark" disabled={busy || !note.trim()}>Save: not sent</button><button type="button" className="text-button" onClick={() => setMode("")}>Cancel</button></div>
          </form>
        )}
        {error && <small className="form-error" role="alert">{error}</small>}
      </span>
      {item.status === "requested" && !mode && (
        <span className="shop-withdrawal-actions">
          <button type="button" className="button button-dark" onClick={() => setMode("sent")}>I sent it…</button>
          <button type="button" className="text-button" onClick={() => setMode("refuse")}>Not sent…</button>
        </span>
      )}
    </li>
  );
}

/** The kinds of withdrawal this admin may answer. */
export function withdrawalKinds(user: Parameters<typeof canAdmin>[0]): Kind[] {
  return [...(canAdmin(user, "shops") ? ["shop" as const] : []), ...(canAdmin(user, "services") ? ["service" as const] : [])];
}

const kindLabels: Record<"all" | Kind, string> = { all: "Shops and services", shop: "Shops", service: "Services", dealer: "Dealers" };

/** Withdrawals waiting to be sent, and the answered ones, from shops and services. */
export default function Withdrawals({ kinds, onCount }: { kinds: Kind[]; onCount?: (waiting: number) => void }) {
  const [items, setItems] = useState<Withdrawal[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [show, setShow] = useState<"all" | Kind>("all");
  const [notice, setNotice] = useState("");
  const kindsKey = kinds.join(",");
  const load = useCallback(async () => {
    const lists = await Promise.all(kindsKey.split(",").filter(Boolean).map(async (kind) => {
      const response = await fetch(`/api/admin/withdrawals?kind=${kind}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "Withdrawals could not be loaded."));
      return (await response.json() as Omit<Withdrawal, "kind">[]).map((item) => ({ ...item, kind: kind as Kind }));
    }));
    const all = lists.flat().sort((a, b) => Number(b.status === "requested") - Number(a.status === "requested") || b.requestedAt.localeCompare(a.requestedAt));
    setItems(all);
    setLoaded(true);
    onCount?.(all.filter((item) => item.status === "requested").length);
  }, [kindsKey, onCount]);
  useEffect(() => { void load().catch((cause) => setNotice(cause instanceof Error ? cause.message : "Withdrawals could not be loaded.")); }, [load]);
  const done = (message: string) => { setNotice(message); void load().catch(() => undefined); };
  const shown = items.filter((item) => show === "all" || item.kind === show);
  const toSend = shown.filter((item) => item.status === "requested");
  const answered = shown.filter((item) => item.status !== "requested");
  const waitingOf = (kind: "all" | Kind) => items.filter((item) => item.status === "requested" && (kind === "all" || item.kind === kind)).length;
  return (
    <section className="viz-root admin-withdrawals" aria-label="Withdrawals">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Withdrawals</p>
          <h2>Money owners asked for</h2>
          <p>Send it, then enter the transaction number and attach the bill: the amount leaves the owner&apos;s balance then. Or say why not, and they can ask for it again.</p>
        </div>
        {kinds.length > 1 && (
          <div className="viz-ranges" role="group" aria-label="Shops or services">
            {(["all", "shop", "service"] as const).map((option) => (
              <button type="button" key={option} className={show === option ? "selected" : ""} aria-pressed={show === option} onClick={() => setShow(option)}>
                {show === option && <span aria-hidden="true">✓ </span>}{kindLabels[option]} · {waitingOf(option)}
              </button>
            ))}
          </div>
        )}
      </div>
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {loaded && toSend.length === 0 && <p className="service-hint">Nothing to send right now. When an owner asks, it shows here and you get a notification.</p>}
      {toSend.length > 0 && (
        <section className="service-reviews-waiting" aria-label="Money to send">
          <p className="eyebrow">Money to send · {toSend.length}</p>
          <ul className="shop-withdrawals">{toSend.map((item) => <WithdrawalRow key={item.id} item={item} onDone={done} />)}</ul>
        </section>
      )}
      {answered.length > 0 && (
        <details className="delivered-history">
          <summary>Withdrawals answered ({answered.length})</summary>
          <ul className="shop-withdrawals">{answered.map((item) => <WithdrawalRow key={item.id} item={item} onDone={done} />)}</ul>
        </details>
      )}
    </section>
  );
}
