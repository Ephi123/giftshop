"use client";

import { giftInterests, giftOccasions, giftRelations, MAX_AGE, type GiftFit } from "../lib/giftFinder";
import { usePreferences } from "../components/Preferences";
import { tKey } from "../lib/i18n";
import SearchList from "./SearchList";

// "Who is it a good gift for?" in the product and package forms. Customers who use "Help
// me choose" on the shop only see gifts that suit the person they describe.

const ages: { name: string; from: number | null; to: number | null }[] = [
  { name: tKey("All ages"), from: null, to: null },
  { name: tKey("Babies (0 to 2)"), from: 0, to: 2 },
  { name: tKey("Children (3 to 12)"), from: 3, to: 12 },
  { name: tKey("Teenagers (13 to 17)"), from: 13, to: 17 },
  { name: tKey("Adults (18 and over)"), from: 18, to: null },
  { name: tKey("Older people (60 and over)"), from: 60, to: null },
];
const OWN = "own";

const readAge = (value: string) => (value === "" ? null : Number(value));

export default function GiftFitFields({ fit, onChange }: { fit: GiftFit; onChange: (fit: GiftFit) => void }) {
  const { t } = usePreferences();
  const ageChoice = ages.findIndex((age) => age.from === fit.ageFrom && age.to === fit.ageTo);

  return (
    <fieldset className="gift-fit">
      <legend>{t("Who is it a good gift for?")}</legend>
      <p className="shipping-note">{t("This helps customers who use “Help me choose” on the shop. Leave anything that doesn’t matter.")}</p>
      <div className="form-pair">
        <label className="field-label">{t("Sex")}
          <select value={fit.sex} onChange={(event) => onChange({ ...fit, sex: event.target.value as GiftFit["sex"] })}>
            <option value="any">{t("Anyone")}</option>
            <option value="female">{t("Women and girls")}</option>
            <option value="male">{t("Men and boys")}</option>
          </select>
        </label>
        <label className="field-label">{t("Age")}
          <select
            value={ageChoice < 0 ? OWN : ageChoice}
            onChange={(event) => {
              const chosen = ages[Number(event.target.value)] ?? { from: 18, to: 40 };
              onChange({ ...fit, ageFrom: chosen.from, ageTo: chosen.to });
            }}
          >
            {ages.map((age, index) => <option value={index} key={age.name}>{t(age.name)}</option>)}
            <option value={OWN}>{t("Choose ages…")}</option>
          </select>
        </label>
      </div>
      {ageChoice !== 0 && (
        <div className="form-pair">
          <label className="field-label">{t("From age")}
            <input type="number" inputMode="numeric" min="0" max={MAX_AGE} step="1" value={fit.ageFrom ?? ""} placeholder={t("Any")} onChange={(event) => onChange({ ...fit, ageFrom: readAge(event.target.value) })} />
          </label>
          <label className="field-label">{t("To age")}
            <input type="number" inputMode="numeric" min="0" max={MAX_AGE} step="1" value={fit.ageTo ?? ""} placeholder={t("Any")} onChange={(event) => onChange({ ...fit, ageTo: readAge(event.target.value) })} />
          </label>
        </div>
      )}
      <Picks label={t("Who they are to the customer")} nothing={t("Anyone")} options={giftRelations} picked={fit.relations} onChange={(relations) => onChange({ ...fit, relations })} />
      <Picks label={t("Occasions")} nothing={t("Any occasion")} options={giftOccasions} picked={fit.occasions} onChange={(occasions) => onChange({ ...fit, occasions })} />
      <Picks label={t("For people who love")} nothing={t("Nothing special")} options={giftInterests} picked={fit.interests} onChange={(interests) => onChange({ ...fit, interests })} />
    </fieldset>
  );
}

function Picks({ label, nothing, options, picked, onChange }: {
  label: string;
  /** What it means when nothing is picked. */
  nothing: string;
  options: { key: string; en: string; am: string }[];
  picked: string[];
  onChange: (picked: string[]) => void;
}) {
  const { t, lang } = usePreferences();
  const nameOf = (option: { en: string; am: string }) => (lang === "am" ? option.am : option.en);
  return (
    <div className="gift-fit-picks">
      <SearchList
        label={label}
        placeholder={picked.length ? t("Add another…") : t("{nothing}. Search to choose…", { nothing })}
        emptyText={t("Everything is chosen.")}
        options={options.filter((option) => !picked.includes(option.key)).map((option) => ({ id: option.key, name: nameOf(option), keywords: `${option.en} ${option.am}` }))}
        onPick={(key) => onChange([...picked, key])}
      />
      {picked.length > 0 && (
        <ul className="picked-chips" aria-label={label}>
          {options.filter((option) => picked.includes(option.key)).map((option) => (
            <li key={option.key}>
              {nameOf(option)}
              <button type="button" onClick={() => onChange(picked.filter((key) => key !== option.key))} aria-label={t("Remove {name}", { name: nameOf(option) })}>×</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
