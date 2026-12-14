"use client";

import { useState } from "react";
import { usePreferences } from "./Preferences";
import { readApiError } from "./form";
import { sellerPolicy, sellerPolicyVersion } from "../lib/sellerPolicy";

// Mesbo's seller policy, and the step where a shop owner or service owner agrees to it.

export function SellerPolicyText() {
  const { t } = usePreferences();
  return (
    <div className="seller-policy-text">
      {sellerPolicy.map((section, index) => (
        <section key={section.title}>
          <h3><span>{index + 1}</span>{t(section.title)}</h3>
          <ul>{section.points.map((point) => <li key={point}>{t(point)}</li>)}</ul>
        </section>
      ))}
    </div>
  );
}

/** What the owner's policy address answers. */
export type Policy = { version: string; agreedVersion: string | null; agreedAt: string | null };

/** On the Papers tab: when they agreed, and the policy to read again. */
export function PolicyAgreed({ policy }: { policy: Policy }) {
  const { t, lang } = usePreferences();
  return (
    <details className="seller-policy-read">
      <summary>{t("Mesbo's seller policy")}{policy.agreedAt && ` · ${t("you agreed on {date}", { date: new Date(policy.agreedAt).toLocaleDateString(lang === "am" ? "am-ET" : [], { dateStyle: "medium" }) })}`}</summary>
      <SellerPolicyText />
    </details>
  );
}

/** Shown instead of the owner's page until they agree to the current policy. */
export function AgreeToPolicy({ address, again, onAgreed }: {
  /** The owner's policy address, such as /api/shop-owner/policy. */
  address: string;
  /** They agreed to an older version before. */
  again: boolean;
  onAgreed: () => void;
}) {
  const { t } = usePreferences();
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function agree() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(address, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: sellerPolicyVersion }) });
      if (!response.ok) throw new Error(await readApiError(response, "Your answer could not be saved. Please try again."));
      onAgreed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your answer could not be saved. Please try again.");
      setBusy(false);
    }
  }

  return (
    <section className="seller-policy" aria-labelledby="seller-policy-title">
      <p className="eyebrow">{t("Before you start")}</p>
      <h2 id="seller-policy-title">{t("Mesbo's seller policy")}</h2>
      <p>{again ? t("Mesbo changed its seller policy. Read it and agree to go on.") : t("Read how selling on Mesbo works, and agree to it to open your page.")}</p>
      <SellerPolicyText />
      <label className="seller-policy-agree">
        <input type="checkbox" checked={ticked} onChange={(event) => setTicked(event.target.checked)} />
        <span>{t("I have read Mesbo's seller policy and I agree to follow it.")}</span>
      </label>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <button type="button" className="button button-dark" disabled={!ticked || busy} onClick={() => void agree()}>
        {busy ? t("Saving…") : t("Agree and continue")} <span>→</span>
      </button>
    </section>
  );
}
