"use client";

import { giftInterests, giftOccasions, giftRelations, MAX_AGE, type GiftFit } from "../lib/giftFinder";
import SearchList from "./SearchList";

// "Who is it a good gift for?" in the product and package forms. Customers who use "Help
// me choose" on the shop only see gifts that suit the person they describe.

const ages: { name: string; from: number | null; to: number | null }[] = [
  { name: "All ages", from: null, to: null },
  { name: "Babies (0 to 2)", from: 0, to: 2 },
  { name: "Children (3 to 12)", from: 3, to: 12 },
  { name: "Teenagers (13 to 17)", from: 13, to: 17 },
  { name: "Adults (18 and over)", from: 18, to: null },
  { name: "Older people (60 and over)", from: 60, to: null },
];
const OWN = "own";

const readAge = (value: string) => (value === "" ? null : Number(value));

export default function GiftFitFields({ fit, onChange }: { fit: GiftFit; onChange: (fit: GiftFit) => void }) {
  const ageChoice = ages.findIndex((age) => age.from === fit.ageFrom && age.to === fit.ageTo);

  return (
    <fieldset className="gift-fit">
      <legend>Who is it a good gift for?</legend>
      <p className="shipping-note">This helps customers who use “Help me choose” on the shop. Leave anything that doesn’t matter.</p>
      <div className="form-pair">
        <label className="field-label">Sex
          <select value={fit.sex} onChange={(event) => onChange({ ...fit, sex: event.target.value as GiftFit["sex"] })}>
            <option value="any">Anyone</option>
            <option value="female">Women and girls</option>
            <option value="male">Men and boys</option>
          </select>
        </label>
        <label className="field-label">Age
          <select
            value={ageChoice < 0 ? OWN : ageChoice}
            onChange={(event) => {
              const chosen = ages[Number(event.target.value)] ?? { from: 18, to: 40 };
              onChange({ ...fit, ageFrom: chosen.from, ageTo: chosen.to });
            }}
          >
            {ages.map((age, index) => <option value={index} key={age.name}>{age.name}</option>)}
            <option value={OWN}>Choose ages…</option>
          </select>
        </label>
      </div>
      {ageChoice !== 0 && (
        <div className="form-pair">
          <label className="field-label">From age
            <input type="number" inputMode="numeric" min="0" max={MAX_AGE} step="1" value={fit.ageFrom ?? ""} placeholder="Any" onChange={(event) => onChange({ ...fit, ageFrom: readAge(event.target.value) })} />
          </label>
          <label className="field-label">To age
            <input type="number" inputMode="numeric" min="0" max={MAX_AGE} step="1" value={fit.ageTo ?? ""} placeholder="Any" onChange={(event) => onChange({ ...fit, ageTo: readAge(event.target.value) })} />
          </label>
        </div>
      )}
      <Picks label="Who they are to the customer" nothing="Anyone" options={giftRelations} picked={fit.relations} onChange={(relations) => onChange({ ...fit, relations })} />
      <Picks label="Occasions" nothing="Any occasion" options={giftOccasions} picked={fit.occasions} onChange={(occasions) => onChange({ ...fit, occasions })} />
      <Picks label="For people who love" nothing="Nothing special" options={giftInterests} picked={fit.interests} onChange={(interests) => onChange({ ...fit, interests })} />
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
  return (
    <div className="gift-fit-picks">
      <SearchList
        label={label}
        placeholder={picked.length ? "Add another…" : `${nothing}. Search to choose…`}
        emptyText="Everything is chosen."
        options={options.filter((option) => !picked.includes(option.key)).map((option) => ({ id: option.key, name: option.en, keywords: option.am }))}
        onPick={(key) => onChange([...picked, key])}
      />
      {picked.length > 0 && (
        <ul className="picked-chips" aria-label={`${label}: chosen`}>
          {options.filter((option) => picked.includes(option.key)).map((option) => (
            <li key={option.key}>
              {option.en}
              <button type="button" onClick={() => onChange(picked.filter((key) => key !== option.key))} aria-label={`Remove ${option.en}`}>×</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
