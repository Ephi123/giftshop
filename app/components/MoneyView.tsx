"use client";

import { type FormEvent, useState } from "react";
import { usePreferences } from "./Preferences";
import { readApiError } from "./form";
import { checkWithdrawal, type ShopBalance, type ShopWithdrawal } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";

// A shop owner's or service owner's money: what they can take out, asking for it, and what
// Mesob sent (with the transaction number and the bill).

export type Money = { balance: ShopBalance; withdrawals: ShopWithdrawal[] };

export default function MoneyView({ money, kind, onDone }: { money: Money; kind: "shop" | "service"; onDone: (message: string) => void }) {
  const { t, lang } = usePreferences();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("telebirr");
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { balance } = money;
  const base = kind === "shop" ? "/api/shop-owner" : "/api/service-owner";
  const minimum = kind === "shop"
    ? t("You can withdraw once you have at least 50 birr from delivered orders.")
    : t("You can withdraw once you have at least 50 birr from finished bookings.");

  async function withdraw(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const checked = checkWithdrawal({ amount: Number(amount), method, account });
    if ("error" in checked) return setError(checked.error);
    if (checked.amount > balance.available) return setError(t("You can withdraw up to {amount}.", { amount: formatPrice(balance.available) }));
    if (!window.confirm(t("Withdraw {amount} to {method} {account}? It leaves your balance when Mesob sends it.", { amount: formatPrice(checked.amount), method: checked.method, account: checked.account }))) return;
    setBusy(true);
    try {
      const response = await fetch(`${base}/withdrawals`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked) });
      if (!response.ok) throw new Error(await readApiError(response, "The withdrawal could not be requested."));
      setAmount("");
      onDone(t("Asked for {amount}. Mesob sends it and tells you.", { amount: formatPrice(checked.amount) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The withdrawal could not be requested.");
    } finally {
      setBusy(false);
    }
  }

  const statusText = (item: ShopWithdrawal) => item.status === "paid" ? `✓ ${t("Sent")}` : item.status === "rejected" ? `✗ ${t("Not sent: you can ask again")}` : `⏳ ${t("Waiting for Mesob to send it")}`;
  return (
    <div className="viz-root shop-money">
      <div className="viz-tiles">
        <div className="viz-tile"><span>{t("Your balance")}</span><b>{formatPrice(balance.balance)}</b><small>{balance.requested > 0 ? t("You can still ask for {amount}", { amount: formatPrice(balance.available) }) : kind === "shop" ? t("From delivered orders") : t("From finished bookings")}</small></div>
        <div className="viz-tile"><span>{t("On the way")}</span><b>{formatPrice(balance.pending)}</b><small>{kind === "shop" ? t("Yours once delivered") : t("Yours once you finish the booking")}</small></div>
        <div className="viz-tile"><span>{t("Being sent")}</span><b>{formatPrice(balance.requested)}</b><small>{t("Asked for: leaves your balance once sent")}</small></div>
        <div className="viz-tile"><span>{t("Withdrawn")}</span><b>{formatPrice(balance.withdrawn)}</b><small>{t("Earned in all: {amount}", { amount: formatPrice(balance.earned) })}</small></div>
      </div>

      <form className="delivery-account-form shop-withdraw" onSubmit={(event) => void withdraw(event)} noValidate>
        <h2>{t("Withdraw money")}</h2>
        <p className="service-hint">{t("Mesob sends it, then tells you here with the transaction number and the bill. It leaves your balance once it's sent.")}</p>
        <div className="form-pair">
          <label className="field-label">{t("Amount (birr)")}
            <input type="number" inputMode="decimal" min="50" step="any" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="500" />
            <button type="button" className="text-button" onClick={() => setAmount(String(balance.available))} disabled={balance.available < 50}>{t("All of it ({amount})", { amount: formatPrice(balance.available) })}</button>
          </label>
          <label className="field-label">{t("Send it to")}
            <select value={["telebirr", "CBE", "Awash Bank", "Dashen Bank", "Bank of Abyssinia"].includes(method) ? method : "other"} onChange={(event) => setMethod(event.target.value === "other" ? "" : event.target.value)}>
              <option value="telebirr">telebirr</option>
              <option value="CBE">CBE (Commercial Bank of Ethiopia)</option>
              <option value="Awash Bank">Awash Bank</option>
              <option value="Dashen Bank">Dashen Bank</option>
              <option value="Bank of Abyssinia">Bank of Abyssinia</option>
              <option value="other">{t("Another bank")}</option>
            </select>
          </label>
        </div>
        <div className="form-pair">
          {!["telebirr", "CBE", "Awash Bank", "Dashen Bank", "Bank of Abyssinia"].includes(method) && (
            <label className="field-label">{t("Bank name")}
              <input value={method} onChange={(event) => setMethod(event.target.value)} maxLength={40} />
            </label>
          )}
          <label className="field-label">{method === "telebirr" ? t("telebirr phone number") : t("Account number")}
            <input value={account} onChange={(event) => setAccount(event.target.value)} maxLength={80} inputMode={method === "telebirr" ? "tel" : "numeric"} placeholder={method === "telebirr" ? "0912 345 678" : "1000123456789"} />
          </label>
        </div>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <button type="submit" className="button button-dark" disabled={busy || balance.available < 50}>{busy ? t("Saving…") : t("Withdraw")}</button>
        {balance.available < 50 && <small className="service-hint">{minimum}</small>}
      </form>

      {money.withdrawals.length > 0 && (
        <section className="viz-card">
          <header className="viz-card-head"><div><h3>{t("Your withdrawals")}</h3></div></header>
          <div className="viz-table-wrap">
            <table className="viz-table shop-withdrawal-table"><thead><tr><th>{t("Asked on")}</th><th>{t("Amount")}</th><th>{t("Sent to")}</th><th>{t("State")}</th></tr></thead>
              <tbody>{money.withdrawals.map((item) => (
                <tr key={item.id}>
                  <td data-label={t("Asked on")}>{new Date(item.requestedAt).toLocaleDateString(lang === "am" ? "am-ET" : [], { dateStyle: "medium" })}</td>
                  <td data-label={t("Amount")}>{formatPrice(item.amount)}</td><td data-label={t("Sent to")}>{item.method} {item.account}</td>
                  <td data-label={t("State")}>
                    {statusText(item)}{item.note ? ` · ${item.note}` : ""}
                    {item.transactionRef && <small className="withdrawal-ref">{t("Transaction number")}: <b>{item.transactionRef}</b>{item.hasReceipt && <> · <a href={`${base}/withdrawals/${item.id}/receipt`} target="_blank" rel="noreferrer">{t("See the bill")} ↗</a></>}</small>}
                  </td>
                </tr>
              ))}</tbody></table>
          </div>
        </section>
      )}
    </div>
  );
}
