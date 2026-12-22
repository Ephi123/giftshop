"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "../components/Preferences";

type City = { id: string; name: string; nameAm: string };

/** My shop → the city the shop is in: its products come first for customers there. */
export default function ShopCity({ onlyIfMissing = false }: { onlyIfMissing?: boolean }) {
  const { t, lang } = usePreferences();
  const [cities, setCities] = useState<City[]>([]);
  const [cityId, setCityId] = useState<string | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    void Promise.all([
      fetch("/api/delivery-cities", { cache: "no-store" }).then((response) => response.ok ? response.json() : []),
      fetch("/api/shop-owner/city", { cache: "no-store" }).then((response) => response.ok ? response.json() : { cityId: null }),
    ]).then(([list, mine]) => {
      setCities(Array.isArray(list) ? list as City[] : []);
      setCityId((mine as { cityId: string | null }).cityId);
    }).catch(() => setCityId(null));
  }, []);

  async function choose(next: string) {
    if (!next || next === cityId) return;
    setSaving(true);
    setMessage("");
    setProblem("");
    try {
      const response = await fetch("/api/shop-owner/city", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cityId: next }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || t("Your city could not be saved."));
      setCityId(next);
      setMessage(t("Saved. Customers in this city see your products first."));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : t("Your city could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  if (cityId === undefined || cities.length === 0 || (onlyIfMissing && cityId && !message)) return null;
  const nameOf = (city: City) => (lang === "am" && city.nameAm) || city.name;
  return (
    <section className={`shop-city${cityId ? "" : " missing"}`} aria-label={t("Your shop's city")}>
      <div>
        <b>{t("Your shop's city")}</b>
        <small>{cityId ? t("Customers in this city see your products first.") : t("Choose the city your shop is in, so customers near you find your products first.")}</small>
      </div>
      <select value={cityId ?? ""} disabled={saving} onChange={(event) => void choose(event.target.value)} aria-label={t("Your shop's city")}>
        {!cityId && <option value="">{t("Choose a city")}</option>}
        {cities.map((city) => <option value={city.id} key={city.id}>{nameOf(city)}</option>)}
      </select>
      {message && <p className="shop-city-note" role="status">{message}</p>}
      {problem && <p className="form-error" role="alert">{problem}</p>}
    </section>
  );
}
