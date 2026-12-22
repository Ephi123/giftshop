"use client";

import { type FormEvent, useEffect, useState } from "react";
import { usePreferences } from "./Preferences";
import { PasswordInput, readApiError } from "./form";
import { checkWithdrawal, type CodeChannel, type ShopBalance, type ShopWithdrawal, type WithdrawalConfirmWays, type WithdrawalRequest } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";

// A shop owner's or service owner's money: what they can take out, asking for it, and what
// Mesob sent (with the transaction number and the bill). Asking takes two steps: where it goes with
// the password, then a code from the owner's phone or email.

export type Money = { balance: ShopBalance; withdrawals: ShopWithdrawal[]; confirm: WithdrawalConfirmWays };

const banks = ["telebirr", "CBE", "Awash Bank", "Dashen Bank", "Bank of Abyssinia"];

export default function MoneyView({ money, kind, onDone }: { money: Money; kind: "shop" | "service" | "dealer"; onDone: (message: string) => void }) {
  const { t, lang } = usePreferences();
  const [amount, setAmount] = useState("");
  // Filled in from last time.
  const last = money.withdrawals[0];
  const [method, setMethod] = useState(last?.method ?? "telebirr");
  const [account, setAccount] = useState(last?.account ?? "");
  const [accountName, setAccountName] = useState(last?.accountName ?? "");
  const [password, setPassword] = useState("");
  const { confirm } = money;
  const [channel, setChannel] = useState<CodeChannel>(confirm.phone ? "sms" : "email");
  const [asked, setAsked] = useState<{ request: WithdrawalRequest; id: string; sentTo: string; demoCode?: string } | null>(null);
  const [code, setCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { balance } = money;
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);
  const base = kind === "shop" ? "/api/shop-owner" : kind === "dealer" ? "/api/dealer" : "/api/service-owner";
  const minimum = kind !== "service"
    ? t("You can withdraw once you have at least 50 birr from delivered orders.")
    : t("You can withdraw once you have at least 50 birr from finished bookings.");

  async function post(body: Record<string, unknown>) {
    const response = await fetch(`${base}/withdrawals`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(await readApiError(response, "The withdrawal could not be requested."));
    return response.json() as Promise<unknown>;
  }

  async function sendCode(by: CodeChannel) {
    setError("");
    const request = checkWithdrawal({ amount: Number(amount), method, account, accountName });
    if ("error" in request) return setError(request.error);
    if (request.amount > balance.available) return setError(t("You can withdraw up to {amount}.", { amount: formatPrice(balance.available) }));
    if (!password) return setError(t("Enter your password."));
    setBusy(true);
    try {
      const sent = await post({ step: "code", ...request, password, channel: by }) as { confirmationId: string; sentTo: string; demoCode?: string };
      setAsked({ request, id: sent.confirmationId, sentTo: sent.sentTo, demoCode: sent.demoCode });
      setChannel(by);
      setCode("");
      setResendIn(60);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The withdrawal could not be requested.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!asked) return;
    setError("");
    if (!/^\d{6}$/.test(code)) return setError("The verification code is exactly 6 digits.");
    setBusy(true);
    try {
      await post({ step: "confirm", confirmationId: asked.id, code });
      setAsked(null);
      setAmount("");
      setPassword("");
      setCode("");
      onDone(t("Asked for {amount}. Mesob sends it and tells you.", { amount: formatPrice(asked.request.amount) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The withdrawal could not be requested.");
    } finally {
      setBusy(false);
    }
  }

  const otherWay: CodeChannel | null = channel === "sms" ? (confirm.email ? "email" : null) : (confirm.phone ? "sms" : null);
  const ready = confirm.hasPassword && Boolean(confirm.phone || confirm.email);
  const statusText = (item: ShopWithdrawal) => item.status === "paid" ? `✓ ${t("Sent")}` : item.status === "rejected" ? `✗ ${t("Not sent: you can ask again")}` : `⏳ ${t("Waiting for Mesob to send it")}`;
  return (
    <div className="viz-root shop-money">
      <div className="viz-tiles">
        <div className="viz-tile"><span>{t("Your balance")}</span><b>{formatPrice(balance.balance)}</b><small>{balance.requested > 0 ? t("You can still ask for {amount}", { amount: formatPrice(balance.available) }) : kind !== "service" ? t("From delivered orders") : t("From finished bookings")}</small></div>
        <div className="viz-tile"><span>{t("On the way")}</span><b>{formatPrice(balance.pending)}</b><small>{kind !== "service" ? t("Yours once delivered") : t("Yours once you finish the booking")}</small></div>
        <div className="viz-tile"><span>{t("Being sent")}</span><b>{formatPrice(balance.requested)}</b><small>{t("Asked for: leaves your balance once sent")}</small></div>
        <div className="viz-tile"><span>{t("Withdrawn")}</span><b>{formatPrice(balance.withdrawn)}</b><small>{t("Earned in all: {amount}", { amount: formatPrice(balance.earned) })}</small></div>
      </div>

      {asked ? (
        <form className="delivery-account-form shop-withdraw" onSubmit={(event) => void confirmCode(event)} noValidate>
          <h2>{t("Confirm it's you")}</h2>
          <dl className="withdraw-summary">
            <div><dt>{t("Amount")}</dt><dd>{formatPrice(asked.request.amount)}</dd></div>
            <div><dt>{t("Send it to")}</dt><dd>{asked.request.method}</dd></div>
            <div><dt>{asked.request.method === "telebirr" ? t("telebirr phone number") : t("Account number")}</dt><dd>{asked.request.account}</dd></div>
            <div><dt>{t("Name on the account")}</dt><dd>{asked.request.accountName}</dd></div>
          </dl>
          <p className="service-hint" aria-live="polite">{asked.demoCode
            ? t("Test mode: your code is {code}. No SMS was sent to {phone}.", { code: asked.demoCode, phone: asked.sentTo })
            : t("We sent a 6-digit code to {phone}. It expires in 10 minutes.", { phone: asked.sentTo })}</p>
          <label className="field-label">{t("Verification code")}
            <input className="otp-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••" maxLength={6} autoFocus />
          </label>
          {error && <p className="form-error" role="alert">{t(error)}</p>}
          <button type="submit" className="button button-dark" disabled={busy || code.length !== 6}>{busy ? t("Verifying…") : t("Confirm and withdraw")}</button>
          <div className="withdraw-code-actions">
            <button type="button" className="text-button" disabled={busy || resendIn > 0} onClick={() => void sendCode(channel)}>{resendIn > 0 ? t("Resend code in {seconds}s", { seconds: resendIn }) : t("Resend code")}</button>
            {otherWay && resendIn <= 0 && <button type="button" className="text-button" disabled={busy} onClick={() => void sendCode(otherWay)}>{otherWay === "email" ? t("Email it instead") : t("Text it instead")}</button>}
            <button type="button" className="text-button" disabled={busy} onClick={() => { setAsked(null); setCode(""); setError(""); }}>{t("Change the details")}</button>
          </div>
        </form>
      ) : (
      <form className="delivery-account-form shop-withdraw" onSubmit={(event) => { event.preventDefault(); void sendCode(channel); }} noValidate>
        <h2>{t("Withdraw money")}</h2>
        <p className="service-hint">{t("Mesob sends it, then tells you here with the transaction number and the bill. It leaves your balance once it's sent.")}</p>
        <div className="form-pair">
          <label className="field-label">{t("Amount (birr)")}
            <input type="number" inputMode="decimal" min="50" step="any" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="500" />
            <button type="button" className="text-button" onClick={() => setAmount(String(balance.available))} disabled={balance.available < 50}>{t("All of it ({amount})", { amount: formatPrice(balance.available) })}</button>
          </label>
          <label className="field-label">{t("Send it to")}
            <select value={banks.includes(method) ? method : "other"} onChange={(event) => setMethod(event.target.value === "other" ? "" : event.target.value)}>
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
          {!banks.includes(method) && (
            <label className="field-label">{t("Bank name")}
              <input value={method} onChange={(event) => setMethod(event.target.value)} maxLength={40} />
            </label>
          )}
          <label className="field-label">{method === "telebirr" ? t("telebirr phone number") : t("Account number")}
            <input value={account} onChange={(event) => setAccount(event.target.value)} maxLength={30} autoComplete="off" inputMode={method === "telebirr" ? "tel" : "numeric"} placeholder={method === "telebirr" ? "0912 345 678" : "1000123456789"} />
          </label>
        </div>
        <label className="field-label">{t("Name on the account")}
          <input value={accountName} onChange={(event) => setAccountName(event.target.value)} maxLength={80} autoComplete="off" placeholder={t("Full name, as the bank has it")} />
        </label>
        {ready ? (
          <>
            <label className="field-label">{t("Your Mesob password")}
              <PasswordInput value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" maxLength={128} />
            </label>
            {confirm.phone && confirm.email ? (
              <label className="field-label">{t("Get a code to confirm")}
                <select value={channel} onChange={(event) => setChannel(event.target.value === "email" ? "email" : "sms")}>
                  <option value="sms">{t("By SMS to {phone}", { phone: confirm.phone })}</option>
                  <option value="email">{t("By email to {email}", { email: confirm.email })}</option>
                </select>
              </label>
            ) : <p className="service-hint">{confirm.phone ? t("We'll send a code by SMS to {phone}.", { phone: confirm.phone }) : t("We'll email a code to {email}.", { email: confirm.email || "" })}</p>}
          </>
        ) : (
          <p className="form-error">{confirm.hasPassword ? t("Verify your phone number in your profile first.") : t("Set a password in your profile first. You need it to withdraw money.")} <a href={confirm.hasPassword ? "/account/profile" : "/account/security"}>{t("Open my profile")} →</a></p>
        )}
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <button type="submit" className="button button-dark" disabled={busy || !ready || balance.available < 50}>{busy ? t("Sending…") : t("Continue")}</button>
        {balance.available < 50 && <small className="service-hint">{minimum}</small>}
      </form>
      )}

      {money.withdrawals.length > 0 && (
        <section className="viz-card">
          <header className="viz-card-head"><div><h3>{t("Your withdrawals")}</h3></div></header>
          <div className="viz-table-wrap">
            <table className="viz-table shop-withdrawal-table"><thead><tr><th>{t("Asked on")}</th><th>{t("Amount")}</th><th>{t("Sent to")}</th><th>{t("State")}</th></tr></thead>
              <tbody>{money.withdrawals.map((item) => (
                <tr key={item.id}>
                  <td data-label={t("Asked on")}>{new Date(item.requestedAt).toLocaleDateString(lang === "am" ? "am-ET" : [], { dateStyle: "medium" })}</td>
                  <td data-label={t("Amount")}>{formatPrice(item.amount)}</td><td data-label={t("Sent to")}><span>{item.method} {item.account}{item.accountName && <small className="withdrawal-ref">{item.accountName}</small>}</span></td>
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
