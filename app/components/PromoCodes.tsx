"use client";

import { type FormEvent, useState } from "react";
import { type PromoCode, normalizeCode, promoLimits } from "../lib/dealers";
import { tKey } from "../lib/i18n";
import { readApiError } from "./form";
import { usePreferences } from "./Preferences";

// Making promo codes and turning them on or off: shop owners, service owners and the admin.
// create: where a new code is posted; toggle(id): where one is turned on or off.

export default function PromoCodes({ codes, create, toggle, onChange, whoPays, showOwner = false }: {
  codes: PromoCode[];
  create?: string;
  toggle: (id: string) => string;
  onChange: (message: string) => void;
  /** Says who the discount comes from. */
  whoPays: string;
  showOwner?: boolean;
}) {
  const { t } = usePreferences();
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState("10");
  const [maxUses, setMaxUses] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!create) return;
    setError("");
    setBusy("new");
    try {
      const response = await fetch(create, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, percent: Number(percent), maxUses: maxUses ? Number(maxUses) : null, endsOn: endsOn || null }),
      });
      if (!response.ok) throw new Error(await readApiError(response, tKey("The promo code could not be saved.")));
      onChange(t("The promo code {code} is ready. Share it with your customers.", { code: normalizeCode(code) }));
      setCode(""); setMaxUses(""); setEndsOn("");
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("The promo code could not be saved."));
    } finally {
      setBusy("");
    }
  }

  async function setActive(item: PromoCode, active: boolean) {
    setBusy(item.id);
    try {
      const response = await fetch(toggle(item.id), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active }) });
      if (!response.ok) throw new Error(await readApiError(response, tKey("The promo code could not be saved.")));
      onChange(active ? t("{code} works again.", { code: item.code }) : t("{code} is turned off.", { code: item.code }));
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("The promo code could not be saved."));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="promo-codes">
      {create && (
        <form className="promo-form" onSubmit={(event) => void add(event)} noValidate>
          <label className="field-label">{t("Code")}
            <input value={code} onChange={(event) => setCode(normalizeCode(event.target.value))} maxLength={promoLimits.code.max} placeholder="GENNA10" autoCapitalize="characters" />
          </label>
          <label className="field-label">{t("Discount %")}
            <input type="number" min={promoLimits.percent.min} max={promoLimits.percent.max} value={percent} onChange={(event) => setPercent(event.target.value)} />
          </label>
          <label className="field-label">{t("How many times")} <span>{t("OPTIONAL")}</span>
            <input type="number" min={1} value={maxUses} onChange={(event) => setMaxUses(event.target.value)} placeholder={t("No limit")} />
          </label>
          <label className="field-label">{t("Last day")} <span>{t("OPTIONAL")}</span>
            <input type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
          </label>
          <button type="submit" className="button button-dark" disabled={busy === "new"}>{busy === "new" ? t("Saving…") : <>{t("Make the code")} <span>+</span></>}</button>
          <p className="support-note promo-who-pays">{whoPays}</p>
        </form>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {codes.length === 0 ? <p className="support-note">{t("No promo codes yet.")}</p> : (
        <ul className="promo-list">
          {codes.map((item) => {
            const ended = Boolean(item.endsOn && item.endsOn < new Date().toISOString().slice(0, 10));
            const usedUp = item.maxUses !== null && item.uses >= item.maxUses;
            return (
              <li key={item.id} className={item.active && !ended && !usedUp ? "" : "promo-off"}>
                <b className="promo-code">{item.code}</b>
                <span>
                  {t("{percent}% off", { percent: item.percent })}
                  {showOwner && item.ownerName && <> · {item.ownerName}</>}
                  <small>
                    {item.maxUses !== null ? t("Used {uses} of {max} times", { uses: item.uses, max: item.maxUses }) : t("Used {uses} times", { uses: item.uses })}
                    {item.endsOn && <> · {t("until {date}", { date: item.endsOn })}</>}
                    {!item.active ? <> · {t("Off")}</> : ended ? <> · {t("Ended")}</> : usedUp ? <> · {t("Used up")}</> : null}
                  </small>
                </span>
                <button type="button" className="text-button" disabled={busy === item.id} onClick={() => void setActive(item, !item.active)}>
                  {item.active ? t("Turn off") : t("Turn on")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
