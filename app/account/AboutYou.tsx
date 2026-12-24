"use client";

import { useEffect, useState } from "react";
import { readApiError } from "../components/form";
import { useT } from "../components/Preferences";
import { birthYearRange, sexes, sexNames, type CustomerAbout } from "../lib/customerAbout";

// Account → profile: sex and birth year, both optional. Saved as soon as they're chosen.

export default function AboutYou() {
  const t = useT();
  const [about, setAbout] = useState<CustomerAbout | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const thisYear = new Date().getFullYear();
  const { from, to } = birthYearRange(thisYear);

  useEffect(() => {
    void fetch("/api/account/about", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() as Promise<CustomerAbout> : null))
      .then((loaded) => setAbout(loaded ?? { sex: null, birthYear: null }))
      .catch(() => setAbout({ sex: null, birthYear: null }));
  }, []);

  if (!about) return null;

  async function save(next: CustomerAbout) {
    setAbout(next);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/account/about", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
      if (!response.ok) throw new Error(await readApiError(response, "This couldn't be saved. Please try again."));
      setMessage(t("Saved. Thank you!"));
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("This couldn't be saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const years: number[] = [];
  for (let year = to; year >= from; year--) years.push(year);

  return (
    <section className="about-you" aria-label={t("About you")}>
      <h3>{t("About you")} <small>{t("(optional)")}</small></h3>
      <small>{t("Helps Mesob choose gifts and offers for people like you. Only counted together with others; never shown to anyone.")}</small>
      <div className="about-you-fields">
        <label className="field-label">{t("I am")}
          <select value={about.sex ?? ""} disabled={busy} onChange={(event) => void save({ ...about, sex: (event.target.value || null) as CustomerAbout["sex"] })}>
            <option value="">{t("Rather not say")}</option>
            {sexes.map((sex) => <option key={sex} value={sex}>{t(sexNames[sex])}</option>)}
          </select>
        </label>
        <label className="field-label">{t("Year of birth")}
          <select value={about.birthYear ?? ""} disabled={busy} onChange={(event) => void save({ ...about, birthYear: event.target.value ? Number(event.target.value) : null })}>
            <option value="">{t("Rather not say")}</option>
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
      </div>
      {message && <p className="admin-notice" role="status">{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
