"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import ProductMedia from "./ProductMedia";
import { readApiError } from "./form";
import { usePreferences } from "./Preferences";
import { RegularPrice, SaleBadge } from "./SalePrice";
import {
  ABOUT_MAX, giftInterests, giftOccasions, giftRelations, MAX_AGE, noAnswers, reasonIn,
  type GiftAnswers, type GiftSex, type GiftSuggestions, type SuggestedGift,
} from "../lib/giftFinder";
import { packageContents, scaleToBudget, type PackageCartEntry } from "../lib/packages";
import type { Product } from "../lib/shop";
import { soldByAmount, priceUnitLabel } from "../lib/units";
import { usePricing } from "../lib/usePricing";

// "Help me choose": three short steps about the person (who, what for and what they love,
// budget), then gifts and packages that suit them, each with the reason.

const STEPS = 3;
const idOf = (gift: SuggestedGift) => (gift.kind === "product" ? gift.product.id : gift.pkg.id);

type Props = {
  /** Whether it could be added. */
  onAddProduct: (product: Product) => Promise<boolean>;
  onAddPackage: (entry: PackageCartEntry) => void;
  onOpenBag: () => void;
  onClose: () => void;
};

export default function GiftFinder({ onAddProduct, onAddPackage, onOpenBag, onClose }: Props) {
  const { t, lang } = usePreferences();
  const { price, pricing } = usePricing();
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(1);
  const [answers, setAnswers] = useState<GiftAnswers>(noAnswers);
  const [age, setAge] = useState("");
  const [budget, setBudget] = useState("");
  const [usesAi, setUsesAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<GiftSuggestions | null>(null);
  const [shown, setShown] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/gift-finder", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: { ai?: unknown } | null) => { if (active) setUsesAi(Boolean(value?.ai)); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", close);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  // Each step starts at its question, for screen readers and after scrolling down.
  useEffect(() => { heading.current?.focus(); }, [step, busy]);

  const change = (part: Partial<GiftAnswers>) => setAnswers((current) => ({ ...current, ...part }));
  const nameOf = (option: { en: string; am: string }) => (lang === "am" ? option.am : option.en);
  const badAge = age !== "" && !(Number.isInteger(Number(age)) && Number(age) >= 0 && Number(age) <= MAX_AGE);
  const badBudget = budget !== "" && !(Number(budget) > 0);

  async function find(exclude: string[]) {
    setBusy(true);
    setError("");
    setStep(STEPS + 1);
    // Budgets are typed in the buyer's currency; the shop's prices are in birr.
    const amount = Number(budget) * (pricing.currency === "USD" && pricing.etbPerUsd ? pricing.etbPerUsd : 1);
    try {
      const response = await fetch("/api/gift-finder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers: { ...answers, age: age === "" ? null : Number(age), budget: budget === "" ? null : Math.round(amount * 100) / 100 },
          exclude,
        }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Gift suggestions aren't available right now."));
      const found = await response.json() as GiftSuggestions;
      setResult(found);
      setShown([...exclude, ...found.gifts.map(idOf)]);
    } catch (cause) {
      setResult(null);
      setError(t(cause instanceof Error && cause.message !== "Failed to fetch" ? cause.message : "Gift suggestions aren't available right now."));
    } finally {
      setBusy(false);
    }
  }

  function next(event: FormEvent) {
    event.preventDefault();
    if (step < STEPS) setStep(step + 1);
    else void find([]);
  }

  async function add(gift: SuggestedGift) {
    if (gift.kind === "product") {
      if (!await onAddProduct(gift.product)) return;
    } else {
      const { pkg, budget: fitTo } = gift;
      const fitted = fitTo ? scaleToBudget(pkg.items, pkg.price, fitTo) : null;
      const quantities = fitted?.ok ? fitted.quantities : undefined;
      onAddPackage({
        key: `package:${pkg.id}:${quantities ? fitTo : ""}`, kind: "package", packageId: pkg.id, ...(quantities ? { budget: fitTo } : {}), ...(pkg.sellerId ? { sellerId: pkg.sellerId } : {}),
        name: pkg.name, image: pkg.image, price: fitted?.ok ? fitted.price : pkg.price, items: packageContents(pkg, quantities), quantity: 1,
      });
    }
    setAdded((current) => [...current, idOf(gift)]);
  }

  return (
    <div className="song-chooser-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="song-chooser modal-card gift-finder" role="dialog" aria-modal="true" aria-labelledby="gift-finder-title" aria-busy={busy}>
        <button type="button" className="close-button modal-close" onClick={onClose} aria-label={t("Close")}>×</button>
        <p className="eyebrow">{step <= STEPS ? t("Step {step} of {count}", { step, count: STEPS }) : t("Help me choose")}</p>
        <h2 id="gift-finder-title" tabIndex={-1} ref={heading}>
          {step === 1 ? t("Who is the gift for?")
            : step === 2 ? t("What is it for, and what do they love?")
              : step === 3 ? t("How much would you like to spend?")
                : busy ? t("Looking for the right gift…") : t("Gifts for them")}
        </h2>

        {step <= STEPS ? (
          <form onSubmit={next} noValidate>
            <div className="gift-finder-body">
              {step === 1 && (
                <>
                  <Choices label={t("They are my…")} options={giftRelations.map((option) => ({ key: option.key, name: nameOf(option) }))} chosen={[answers.relation]} onPick={(relation) => change({ relation: relation === answers.relation ? "" : relation })} />
                  <Choices label={t("Sex")} options={[{ key: "female", name: t("Woman or girl") }, { key: "male", name: t("Man or boy") }]} chosen={[answers.sex]} onPick={(sex) => change({ sex: sex === answers.sex ? "" : sex as GiftSex })} />
                  <label className="gift-finder-field"><b>{t("Their age")}</b>
                    <input type="number" inputMode="numeric" min="0" max={MAX_AGE} step="1" value={age} onChange={(event) => setAge(event.target.value)} placeholder={t("e.g. {amount}", { amount: 30 })} aria-invalid={badAge} />
                    {badAge && <small className="field-error" role="alert">{t("Enter an age from 0 to {max}.", { max: MAX_AGE })}</small>}
                  </label>
                </>
              )}
              {step === 2 && (
                <>
                  <Choices label={t("The occasion")} options={giftOccasions.map((option) => ({ key: option.key, name: nameOf(option) }))} chosen={[answers.occasion]} onPick={(occasion) => change({ occasion: occasion === answers.occasion ? "" : occasion })} />
                  <Choices
                    label={t("They love… (choose as many as you like)")}
                    options={giftInterests.map((option) => ({ key: option.key, name: nameOf(option) }))}
                    chosen={answers.interests}
                    onPick={(key) => change({ interests: answers.interests.includes(key) ? answers.interests.filter((other) => other !== key) : [...answers.interests, key] })}
                  />
                </>
              )}
              {step === 3 && (
                <>
                  <label className="gift-finder-field"><b>{t("Your budget ({currency})", { currency: pricing.currency === "USD" ? t("US dollars") : t("birr") })}</b>
                    <input type="number" inputMode="decimal" min="1" step="any" value={budget} onChange={(event) => setBudget(event.target.value)} placeholder={t("e.g. {amount}", { amount: pricing.currency === "USD" ? "50" : "3000" })} aria-invalid={badBudget} />
                    {badBudget && <small className="field-error" role="alert">{t("Enter an amount above 0, or leave it empty.")}</small>}
                  </label>
                  <label className="gift-finder-field"><b>{t("Anything else about them?")}</b>
                    <textarea rows={3} maxLength={ABOUT_MAX} value={answers.about} onChange={(event) => change({ about: event.target.value })} placeholder={t("e.g. She drinks coffee every morning and just moved to a new house.")} />
                  </label>
                  {usesAi && <p className="privacy-note">{t("Uses Google Gemini AI: your answers are sent to Google to choose gifts. Please leave out names.")}</p>}
                </>
              )}
              <p className="gift-finder-hint">{t("You can skip any question.")}</p>
            </div>
            <div className="gift-finder-actions">
              {step > 1 && <button type="button" className="button button-outline" onClick={() => setStep(step - 1)}>{t("Back")}</button>}
              <button type="submit" className="button button-dark" disabled={badAge || badBudget}>{step < STEPS ? t("Next") : t("Find gifts")} <span>→</span></button>
            </div>
          </form>
        ) : (
          <>
            <div className="gift-finder-body" aria-live="polite">
              {busy && <p className="song-suggest-loading"><span className="spinner spinner-dark" aria-hidden="true" /> {usesAi ? t("✨ AI is choosing among our gifts…") : t("Matching our gifts to your answers…")}</p>}
              {!busy && error && <p className="form-error" role="alert">{error}</p>}
              {!busy && result && (result.gifts.length ? (
                <>
                  <p className="song-suggestion-source">{result.source === "ai" ? t("✨ Chosen by AI from gifts that suit them") : t("Chosen from gifts that suit them")}</p>
                  <ul className="gift-finder-results">
                    {result.gifts.map((gift) => {
                      const id = idOf(gift);
                      const item = gift.kind === "product" ? gift.product : gift.pkg;
                      const fitted = gift.kind === "package" && gift.budget ? scaleToBudget(gift.pkg.items, gift.pkg.price, gift.budget) : null;
                      const picture = item.image ? <ProductMedia src={item.image} alt="" video="loop" /> : <span aria-hidden="true">🧺</span>;
                      return (
                        <li key={id}>
                          {gift.kind === "product"
                            ? <a className="gift-finder-picture" href={`/product/${id}`} style={{ backgroundColor: gift.product.color }} aria-label={t("View {name}", { name: t(item.name) })}>{picture}</a>
                            : <div className="gift-finder-picture">{picture}</div>}
                          <div className="gift-finder-words">
                            <small>{gift.kind === "product" ? t(gift.product.category) : t("Package")}</small>
                            <h3>{gift.kind === "product" ? <a href={`/product/${id}`}>{t(item.name)}</a> : t(item.name)}</h3>
                            <p>{reasonIn(gift, lang)}</p>
                            {gift.kind === "package" && <p className="gift-finder-contents">{gift.pkg.items.map((line) => t(line.name)).join(" · ")}</p>}
                            <div className="gift-finder-price">
                              <b>{price(fitted?.ok ? fitted.price : item.price)}{gift.kind === "product" && priceUnitLabel(gift.product) && ` ${t(priceUnitLabel(gift.product))}`}</b>
                              {fitted?.ok ? <small>{t("fitted to your budget")}</small> : <><RegularPrice item={item} price={price} /> <SaleBadge item={item} /></>}
                            </div>
                            <button type="button" className="button button-dark" onClick={() => void add(gift)} disabled={added.includes(id)}>{added.includes(id) ? t("In your bag ✓") : t("Add to bag")}</button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <div className="gift-finder-none">
                  <p>{result.lowest !== undefined
                    ? t("Gifts that suit them start at {price}. Try a higher budget.", { price: price(result.lowest) })
                    : t("We have no gift that suits all of this yet. Try changing an answer.")}</p>
                </div>
              ))}
            </div>
            {!busy && (
              <div className="gift-finder-actions">
                <button type="button" className="button button-outline" onClick={() => setStep(result && result.lowest !== undefined ? STEPS : 1)}>{t("Change my answers")}</button>
                {result?.more && <button type="button" className="button button-outline" onClick={() => void find(shown)}>{t("Show other ideas")}</button>}
                {error && <button type="button" className="button button-dark" onClick={() => void find([])}>{t("Try again")}</button>}
                {added.length > 0 && <button type="button" className="button button-dark" onClick={onOpenBag}>{t("Open bag")} <span>→</span></button>}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Choices({ label, options, chosen, onPick }: { label: string; options: { key: string; name: string }[]; chosen: string[]; onPick: (key: string) => void }) {
  return (
    <div className="gift-finder-choices" role="group" aria-label={label}>
      <b aria-hidden="true">{label}</b>
      <div>
        {options.map((option) => (
          <button type="button" key={option.key} className={`category-chip${chosen.includes(option.key) ? " active" : ""}`} aria-pressed={chosen.includes(option.key)} onClick={() => onPick(option.key)}>{option.name}</button>
        ))}
      </div>
    </div>
  );
}
