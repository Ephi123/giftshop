"use client";

import { useState } from "react";
import SiteHeader from "../components/SiteHeader";
import { usePreferences } from "../components/Preferences";
import { readApiError } from "../components/form";

// Opened from the "Stop sale emails" link in an email. It asks first, because some mail
// apps open every link by themselves.

export default function UnsubscribePage() {
  const { t } = usePreferences();
  const [wanted, setWanted] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(on: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/unsubscribe${window.location.search}${on ? "&on=1" : ""}`, { method: "POST" });
      if (!response.ok) throw new Error(await readApiError(response, "That didn't work. Please try again."));
      setWanted(on);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="portal-shell">
      <SiteHeader active="account" />
      <section className="signin-card unsubscribe-card">
        <p className="eyebrow">{t("Sale emails")}</p>
        <h2>{wanted ? t("Stop sale emails?") : t("You won't get sale emails any more.")}</h2>
        <p>{t("You still get every message about your own orders.")}</p>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <button type="button" className="button button-dark" disabled={busy} onClick={() => void change(!wanted)}>
          {wanted ? t("Stop sale emails") : t("Get them again")}
        </button>
      </section>
    </main>
  );
}
