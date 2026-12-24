"use client";

import { type FormEvent, useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { checkReferralSettings, type ReferralSettings } from "../lib/referrals";

// Admin → Charges & shipping → Refer a friend: on or off, the friend's first-order discount, and
// the inviter's one-time reward. Mesob pays both.

type Stats = { invites: number; friends: number; rewards: number; used: number };

export default function ReferralAdmin() {
  const [saved, setSaved] = useState<ReferralSettings | null>(null);
  const [draft, setDraft] = useState({ active: true, friendPercent: "10", rewardPercent: "10", rewardDays: "90" });
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const show = (settings: ReferralSettings, next: Stats) => {
    setSaved(settings);
    setStats(next);
    setDraft({ active: settings.active, friendPercent: String(settings.friendPercent), rewardPercent: String(settings.rewardPercent), rewardDays: String(settings.rewardDays) });
  };

  useEffect(() => {
    void fetch("/api/admin/referrals", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, "Refer a friend could not be loaded."));
        const data = (await response.json()) as { settings: ReferralSettings; stats: Stats };
        show(data.settings, data.stats);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Refer a friend could not be loaded."));
  }, []);

  const input = { active: draft.active, friendPercent: Number(draft.friendPercent), rewardPercent: Number(draft.rewardPercent), rewardDays: Number(draft.rewardDays) };
  const checked = checkReferralSettings(input);
  const same = saved !== null && JSON.stringify(input) === JSON.stringify(saved);

  async function save(event: FormEvent) {
    event.preventDefault();
    if ("error" in checked) { setError(checked.error); return; }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/referrals", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checked) });
      if (!response.ok) throw new Error(await readApiError(response, "The settings couldn't be saved."));
      const data = (await response.json()) as { settings: ReferralSettings; stats: Stats };
      show(data.settings, data.stats);
      setNotice("Saved. Every invite code gives the new discount now.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The settings couldn't be saved.");
    } finally {
      setBusy(false);
    }
  }

  if (!saved) return <section className="service-fee-box shop-charge">{error ? <p className="form-error" role="alert">{error}</p> : <small>Loading…</small>}</section>;

  return (
    <form className="service-fee-box shop-percents shop-charge referral-admin" onSubmit={(event) => void save(event)} noValidate>
      <div>
        <p className="eyebrow">Refer a friend</p>
        <small>Each customer shares their own invite link or code. A friend&apos;s first order gets a discount; once it&apos;s paid, the customer who invited them gets a one-time reward code. Mesob pays both.</small>
      </div>
      <label className="word-card-active">
        <input type="checkbox" checked={draft.active} onChange={(event) => { setDraft({ ...draft, active: event.target.checked }); setNotice(""); }} />
        <span>Invites are on</span>
      </label>
      <div className="referral-admin-fields">
        <label className="shop-percent">Friend&apos;s discount on a first order
          <span className="shop-charge-input"><input type="number" min="1" max="50" step="1" value={draft.friendPercent} onChange={(event) => { setDraft({ ...draft, friendPercent: event.target.value }); setNotice(""); }} /><i>%</i></span>
        </label>
        <label className="shop-percent">Reward for the one who invited
          <span className="shop-charge-input"><input type="number" min="1" max="50" step="1" value={draft.rewardPercent} onChange={(event) => { setDraft({ ...draft, rewardPercent: event.target.value }); setNotice(""); }} /><i>%</i></span>
        </label>
        <label className="shop-percent">A reward code lasts
          <span className="shop-charge-input"><input type="number" min="7" max="365" step="1" value={draft.rewardDays} onChange={(event) => { setDraft({ ...draft, rewardDays: event.target.value }); setNotice(""); }} /><i>days</i></span>
        </label>
      </div>
      {stats && <small className="shop-charge-examples">So far: {stats.invites} customers have an invite code · {stats.friends} friends ordered with one · {stats.rewards} rewards given · {stats.used} rewards used</small>}
      <button type="submit" className="button button-dark" disabled={busy || same}>{busy ? "Saving…" : "Save"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!error && "error" in checked && <p className="form-error" role="alert">{checked.error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
    </form>
  );
}
