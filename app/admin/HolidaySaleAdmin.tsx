"use client";

import { FormEvent, useEffect, useState } from "react";
import { SubmitButton, readApiError } from "../components/form";
import { holidayNames, holidayWishes, holidaysInYear, HOLIDAY_WINDOW_DAYS } from "../lib/holidays";
import {
  saleIsOn, saleLimits, salePrice, todayInEthiopia, validateHolidaySale,
  type HolidaySale, type HolidaySaleAdminData, type SaleAnnouncement, type SaleCatalogCategory,
} from "../lib/holidaySale";
import { defaultCustomLook, holidayTemplates, saleBorders, saleLook, saleTemplateKeys, saleTemplates, type CustomLook } from "../lib/saleTemplates";
import { formatPrice } from "../lib/shop";
import SearchList from "./SearchList";

// Admin → Holiday sale: a percent off chosen categories between two dates, with some
// products left out if wanted, and a button that tells customers about it.

type Draft = Omit<HolidaySale, "percent"> & { percent: string };

const emptyDraft: Draft = {
  name: "", nameAm: "", greeting: "", greetingAm: "", template: "tilet", custom: defaultCustomLook, percent: "", startsOn: "", endsOn: "", enabled: true, categoryIds: [], excludedProductIds: [], packages: false,
};
const showDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;
/** Stands for the ready-made packages in the list of categories. */
const PACKAGES = "packages";

function daysBefore(date: string, days: number) {
  return new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);
}

function statusOf(sale: HolidaySale, today: string) {
  if (!sale.enabled) return `The ${sale.name} sale is turned off. Customers see the usual prices.`;
  if (saleIsOn(sale, today)) return `The ${sale.name} sale is on now: ${sale.percent}% off until ${showDate(sale.endsOn)}.`;
  if (today < sale.startsOn) return `The ${sale.name} sale starts on ${showDate(sale.startsOn)} and ends on ${showDate(sale.endsOn)}.`;
  return `The ${sale.name} sale ended on ${showDate(sale.endsOn)}. Customers see the usual prices.`;
}

export default function HolidaySaleAdmin() {
  const [data, setData] = useState<HolidaySaleAdminData | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load(): Promise<HolidaySaleAdminData> {
    const response = await fetch("/api/holiday-sale?admin=1", { cache: "no-store" });
    if (!response.ok) throw new Error(await readApiError(response, "The holiday sale could not be loaded."));
    return await response.json() as HolidaySaleAdminData;
  }

  useEffect(() => {
    let active = true;
    load().then((loaded) => {
      if (!active) return;
      setData(loaded);
      if (loaded.sale) setDraft({ ...loaded.sale, percent: String(loaded.sale.percent) });
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "The holiday sale could not be loaded.");
    });
    return () => { active = false; };
  }, []);

  const sale = data?.sale ?? null;
  const catalog = data?.catalog ?? [];
  const today = todayInEthiopia();
  const year = Number(today.slice(0, 4));
  const upcoming = [...holidaysInYear(year), ...holidaysInYear(year + 1)].filter((holiday) => holiday.date >= today).slice(0, 5);
  // Products left out of a category that isn't on sale any more don't matter.
  const inChosen = new Set(catalog.filter((category) => draft.categoryIds.includes(category.id)).flatMap((category) => category.products.map((product) => product.id)));
  const checked = validateHolidaySale({ ...draft, percent: Number(draft.percent), excludedProductIds: draft.excludedProductIds.filter((id) => inChosen.has(id)) });
  const percent = Number.isInteger(Number(draft.percent)) ? Math.min(saleLimits.percent, Math.max(0, Number(draft.percent))) : 0;

  function chooseHoliday({ key, date }: (typeof upcoming)[number]) {
    const start = daysBefore(date, HOLIDAY_WINDOW_DAYS - 1);
    setDraft({ ...draft, name: holidayNames[key].en, nameAm: holidayNames[key].am, greeting: holidayWishes[key].en, greetingAm: holidayWishes[key].am, template: holidayTemplates[key], startsOn: start < today ? today : start, endsOn: date, enabled: true });
    setError("");
    setNotice("");
  }

  /** A holiday that isn't in the list: the admin fills in everything and makes the theme. */
  function chooseOwnHoliday() {
    setDraft({ ...draft, name: "", nameAm: "", greeting: "", greetingAm: "", template: "custom", startsOn: today, endsOn: "", enabled: true });
    setError("");
    setNotice("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/holiday-sale", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checked.sale),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The holiday sale could not be saved."));
      const loaded = await load();
      setData(loaded);
      if (loaded.sale) setDraft({ ...loaded.sale, percent: String(loaded.sale.percent) });
      setEditing(false);
      setNotice("Holiday sale saved.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The holiday sale could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function stopEditing() {
    if (sale) setDraft({ ...sale, percent: String(sale.percent) });
    setEditing(false);
    setError("");
  }

  async function remove() {
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/holiday-sale", { method: "DELETE" });
      if (!response.ok) throw new Error(await readApiError(response, "The holiday sale could not be deleted."));
      setData(await load());
      setDraft(emptyDraft);
      setNotice("Holiday sale deleted. Customers see the usual prices.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The holiday sale could not be deleted.");
    }
  }

  return (
    <section className="word-cards-admin" aria-label="Holiday sale">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Percent off</p>
          <h2>Holiday sale</h2>
          <p>Choose the categories, the percent off and the days. Prices go back by themselves after the last day. Shipping is not reduced.</p>
        </div>
      </div>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {!data && !error && <p className="word-card-empty">Loading the holiday sale…</p>}

      {data && sale && !editing && (
        <SavedSale sale={sale} catalog={catalog} status={statusOf(sale, today)} onEdit={() => { setEditing(true); setNotice(""); }} onDelete={remove} />
      )}

      {data && (!sale || editing) && (
        <form className="product-editor shipping-editor" onSubmit={save} noValidate>
          {sale && <p className="sale-status"><b>{statusOf(sale, today)}</b></p>}
          <div className="sale-holidays" role="group" aria-label="Coming holidays">
            {upcoming.map((holiday) => (
              <button type="button" className="category-chip" key={`${holiday.key}-${holiday.date}`} onClick={() => chooseHoliday(holiday)}>
                {holidayNames[holiday.key].en} · {new Date(`${holiday.date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              </button>
            ))}
            <button type="button" className="category-chip" onClick={chooseOwnHoliday}>+ My own holiday</button>
          </div>
          <label className="field-label">Holiday name
            <input value={draft.name} maxLength={saleLimits.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Genna (Christmas)" />
          </label>
          <label className="field-label">Name in Amharic <span>OPTIONAL</span>
            <input lang="am" value={draft.nameAm} maxLength={saleLimits.name} onChange={(event) => setDraft({ ...draft, nameAm: event.target.value })} placeholder="ገና" />
          </label>
          <label className="field-label">Your wish to customers <span>OPTIONAL</span>
            <input value={draft.greeting} maxLength={saleLimits.greeting} onChange={(event) => setDraft({ ...draft, greeting: event.target.value })} placeholder="Merry Christmas!" />
          </label>
          <label className="field-label">Your wish in Amharic <span>OPTIONAL</span>
            <input lang="am" value={draft.greetingAm} maxLength={saleLimits.greeting} onChange={(event) => setDraft({ ...draft, greetingAm: event.target.value })} placeholder="መልካም የገና በዓል!" />
          </label>
          <div className="field-label" id="sale-template-label">Template</div>
          <div className="sale-templates" role="group" aria-labelledby="sale-template-label">
            {saleTemplateKeys.map((key) => {
              const look = saleLook({ template: key, custom: draft.custom });
              const { name, about } = key === "custom" ? { name: "My own", about: "Choose the border and colours" } : saleTemplates[key];
              return (
              <button type="button" key={key} aria-pressed={draft.template === key} onClick={() => setDraft({ ...draft, template: key })}>
                <span className={`tilet-cloth ${look.className}`} style={look.style} aria-hidden="true">
                  <span className="holiday-wish">{draft.greeting.trim() || draft.greetingAm.trim() || "Happy holiday!"}</span>
                  <span className="sale-card-percent">−{percent || 20}%</span>
                </span>
                <span className="sale-template-name"><b>{name}</b> <small>{about}</small></span>
              </button>
              );
            })}
          </div>
          {draft.template === "custom" && <OwnTemplate look={draft.custom} onChange={(change) => setDraft({ ...draft, custom: { ...draft.custom, ...change } })} />}
          {(draft.greeting.trim() || draft.greetingAm.trim()) && (
            <div className={`wish-preview tilet-cloth ${saleLook(draft).className}`} style={saleLook(draft).style} aria-label="How the wish looks">
              {draft.greetingAm.trim() && <p className="holiday-wish" lang="am">{draft.greetingAm}</p>}
              {draft.greeting.trim() && <p className="holiday-wish">{draft.greeting}</p>}
            </div>
          )}
          <label className="field-label">Percent off (%)
            <input type="number" inputMode="numeric" min="1" max={saleLimits.percent} step="1" value={draft.percent} onChange={(event) => setDraft({ ...draft, percent: event.target.value })} placeholder="20" />
          </label>
          <div className="form-pair">
            <label className="field-label">First day
              <input type="date" value={draft.startsOn} onChange={(event) => setDraft({ ...draft, startsOn: event.target.value })} />
            </label>
            <label className="field-label">Last day
              <input type="date" value={draft.endsOn} onChange={(event) => setDraft({ ...draft, endsOn: event.target.value })} />
            </label>
          </div>

          <SaleChoice catalog={catalog} draft={draft} percent={percent} onChange={(change) => setDraft((current) => ({ ...current, ...change }))} />

          <label className="field-label">Sale
            <select value={draft.enabled ? "on" : "off"} onChange={(event) => setDraft({ ...draft, enabled: event.target.value === "on" })}>
              <option value="on">Turned on</option>
              <option value="off">Turned off</option>
            </select>
          </label>
          <p className="shipping-note">Days start and end at midnight in Ethiopia. Orders already placed keep their price.</p>
          <SubmitButton busy={saving} busyLabel="Saving…" className="button button-dark">Save holiday sale</SubmitButton>
          {sale && <button type="button" className="button button-outline sale-cancel" disabled={saving} onClick={stopEditing}>Cancel</button>}
        </form>
      )}

      {data && sale && !editing && sale.enabled && sale.endsOn >= today && (
        <TellCustomers announcement={data.announcement} reload={async () => setData(await load())} />
      )}
    </section>
  );
}

/** The saved sale, with buttons to change or delete it. */
function SavedSale({ sale, catalog, status, onEdit, onDelete }: {
  sale: HolidaySale;
  catalog: SaleCatalogCategory[];
  status: string;
  onEdit: () => void;
  onDelete: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const look = saleLook(sale);
  const onSale = [
    ...catalog.filter((category) => sale.categoryIds.includes(category.id)).map((category) => category.name),
    ...(sale.packages ? ["Ready-made packages"] : []),
  ];
  const leftOut = catalog.filter((category) => sale.categoryIds.includes(category.id))
    .flatMap((category) => category.products).filter((product) => sale.excludedProductIds.includes(product.id));

  async function confirmDelete() {
    setBusy(true);
    await onDelete();
    setBusy(false);
  }

  return (
    <div className="product-editor shipping-editor saved-sale">
      <div className={`wish-preview tilet-cloth ${look.className}`} style={look.style}>
        <p className="holiday-wish">{sale.greeting || sale.greetingAm || sale.name}</p>
        <span className="sale-card-percent">−{sale.percent}%</span>
      </div>
      <p className="sale-status"><b>{status}</b></p>
      <dl>
        <dt>Days</dt><dd>{showDate(sale.startsOn)} – {showDate(sale.endsOn)}</dd>
        <dt>On sale</dt><dd>{onSale.join(", ") || "Nothing"}</dd>
        {leftOut.length > 0 && <><dt>Left out</dt><dd>{leftOut.map((product) => product.name).join(", ")}</dd></>}
      </dl>
      {asking ? (
        <>
          <p className="sale-status"><b>Delete the {sale.name} sale? Prices go back to usual right away. This can&apos;t be undone.</b></p>
          <div className="form-pair">
            <button type="button" className="button sale-delete" disabled={busy} onClick={() => void confirmDelete()}>{busy ? "Deleting…" : "Yes, delete"}</button>
            <button type="button" className="button button-outline" disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </>
      ) : (
        <div className="form-pair">
          <button type="button" className="button button-dark" onClick={onEdit}>Edit sale</button>
          <button type="button" className="button button-outline" onClick={() => setAsking(true)}>Delete sale</button>
        </div>
      )}
    </div>
  );
}

/** The border and the colours of the admin's own template. */
function OwnTemplate({ look, onChange }: { look: CustomLook; onChange: (change: Partial<CustomLook>) => void }) {
  return (
    <div className="own-template">
      <div className="field-label" id="own-border-label">Border</div>
      <div className="own-borders" role="group" aria-labelledby="own-border-label">
        {saleBorders.map(({ key, name }) => (
          <button type="button" key={key} aria-pressed={look.border === key} onClick={() => onChange({ border: key })}>
            <span style={saleLook({ template: "custom", custom: { ...look, border: key } }).style} aria-hidden="true" />
            {name}
          </button>
        ))}
      </div>
      <div className="own-colors">
        {([["main", "Main colour"], ["second", "Second colour"], ["cloth", "Background"]] as const).map(([field, name]) => (
          <label className="field-label" key={field}>{name}
            <input type="color" value={look[field]} onChange={(event) => onChange({ [field]: event.target.value })} />
          </label>
        ))}
      </div>
      <p className="shipping-note">If a colour would be hard to read, the words are made a little lighter or darker.</p>
    </div>
  );
}

/** The categories on sale and the products left out of them, each picked from a list. */
function SaleChoice({ catalog, draft, percent, onChange }: {
  catalog: SaleCatalogCategory[];
  draft: Draft;
  percent: number;
  onChange: (change: Partial<Draft>) => void;
}) {
  const [filter, setFilter] = useState("");
  const chosen = catalog.filter((category) => draft.categoryIds.includes(category.id));
  const notChosen = catalog.filter((category) => !draft.categoryIds.includes(category.id));
  const products = chosen.flatMap((category) => category.products.map((product) => ({ ...product, category })));
  const leftOut = products.filter((product) => draft.excludedProductIds.includes(product.id));
  const shownFilter = chosen.some((category) => category.id === filter) ? filter : "";
  const onSale = products.filter((product) => !draft.excludedProductIds.includes(product.id));

  const addCategory = (id: string) => onChange(id === PACKAGES ? { packages: true } : { categoryIds: [...draft.categoryIds, id] });
  const removeCategory = (category: SaleCatalogCategory) => onChange({
    categoryIds: draft.categoryIds.filter((id) => id !== category.id),
    excludedProductIds: draft.excludedProductIds.filter((id) => !category.products.some((product) => product.id === id)),
  });

  return (
    <>
      <div className="sale-choice">
        <SearchList
          label="Categories on sale"
          placeholder="Search and choose a category…"
          emptyText="Every category is chosen."
          options={[
            ...notChosen.map((category) => ({ id: category.id, name: category.name, note: count(category.products.length, "product") })),
            ...(draft.packages ? [] : [{ id: PACKAGES, name: "Ready-made packages", note: "all packages" }]),
          ]}
          onPick={addCategory}
        />
        {notChosen.length > 1 && (
          <button type="button" className="text-button" onClick={() => onChange({ categoryIds: catalog.map((category) => category.id) })}>Choose all categories</button>
        )}
        {chosen.length === 0 && !draft.packages ? <p className="shipping-note">No category chosen yet.</p> : (
          <ul className="sale-picked" aria-label="Chosen categories">
            {chosen.map((category) => {
              const left = leftOut.filter((product) => product.category.id === category.id).length;
              return (
                <li key={category.id}>
                  <span><b>{category.name}</b> <small>{left ? `${category.products.length - left} of ${count(category.products.length, "product")} on sale` : `${count(category.products.length, "product")} on sale`}</small></span>
                  <button type="button" onClick={() => removeCategory(category)} aria-label={`Remove ${category.name}`}>×</button>
                </li>
              );
            })}
            {draft.packages && (
              <li>
                <span><b>Ready-made packages</b> <small>every package on sale</small></span>
                <button type="button" onClick={() => onChange({ packages: false })} aria-label="Remove ready-made packages">×</button>
              </li>
            )}
          </ul>
        )}
      </div>

      {chosen.length > 0 && (
        <div className="sale-choice">
          {chosen.length > 1 && (
            <label className="field-label">Show products from
              <select value={shownFilter} onChange={(event) => setFilter(event.target.value)}>
                <option value="">All chosen categories</option>
                {chosen.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
              </select>
            </label>
          )}
          <SearchList
            label="Products to leave out of the sale"
            placeholder="Search and choose a product…"
            emptyText="Every product here is left out."
            options={onSale.filter((product) => !shownFilter || product.category.id === shownFilter).map((product) => ({
              id: product.id,
              name: product.name,
              keywords: product.category.name,
              note: percent > 0 ? <><s>{formatPrice(product.price)}</s> <b>{formatPrice(salePrice(product.price, percent))}</b></> : formatPrice(product.price),
            }))}
            onPick={(id) => onChange({ excludedProductIds: [...draft.excludedProductIds, id] })}
          />
          {leftOut.length === 0 ? <p className="shipping-note">No product is left out: everything in these categories is on sale.</p> : (
            <ul className="sale-picked" aria-label="Products left out">
              {leftOut.map((product) => (
                <li key={product.id}>
                  <span><b>{product.name}</b> <small>{product.category.name} · stays {formatPrice(product.price)}</small></span>
                  <button type="button" onClick={() => onChange({ excludedProductIds: draft.excludedProductIds.filter((id) => id !== product.id) })} aria-label={`Put ${product.name} back on sale`}>×</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

function TellCustomers({ announcement, reload }: { announcement: SaleAnnouncement; reload: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { notifiedAt, emailedAt, waiting, sent, failed, customers, emails, emailProblem } = announcement;
  const notify = !notifiedAt;
  const email = !emailProblem && (!emailedAt || waiting > 0);
  const toEmail = emailedAt ? waiting : emails;
  const sending = Boolean(emailedAt && waiting > 0 && !announcement.error);

  // Follow the emails while they are being sent.
  useEffect(() => {
    if (!sending) return;
    const timer = window.setInterval(() => void reload().catch(() => undefined), 4000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sending]);

  async function tell() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/holiday-sale/announce", { method: "POST" });
      if (!response.ok) throw new Error(await readApiError(response, "Customers could not be told about the sale."));
      setAsking(false);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Customers could not be told about the sale.");
    } finally {
      setBusy(false);
    }
  }

  const plan = [notify && `a notification to ${count(customers, "customer")}`, email && `an email to ${count(toEmail, "customer")}`].filter(Boolean).join(" and ");
  return (
    <div className="product-editor shipping-editor">
      <h2>Tell customers</h2>
      <p className="shipping-note">The sale shows on the shop and at the top of each customer&apos;s account by itself. Here you can also send it to them. Each customer is told once per sale.</p>
      {notifiedAt && <p className="sale-status">🔔 Notifications sent on {new Date(notifiedAt).toLocaleString()}.</p>}
      {emailedAt && (
        <p className="sale-status" aria-live="polite">
          ✉ {count(sent, "email")} sent{waiting > 0 && `, ${waiting} waiting`}{failed > 0 && `, ${failed} could not be delivered`}.
        </p>
      )}
      {emailProblem && <p className="sale-status">✉ {emailProblem}</p>}
      {(error || announcement.error) && <p className="form-error" role="alert">{error || `Sending emails stopped. ${announcement.error}`}</p>}
      {(notify || email) && (asking ? (
          <>
            <p className="sale-status"><b>Send {plan}? This can&apos;t be undone.</b></p>
            <div className="form-pair">
              <button type="button" className="button button-dark" disabled={busy} onClick={() => void tell()}>{busy ? "Sending…" : "Yes, send"}</button>
              <button type="button" className="button button-outline" disabled={busy} onClick={() => setAsking(false)}>Not now</button>
            </div>
          </>
        ) : (
          <button type="button" className="button button-dark" onClick={() => setAsking(true)}>
            {notify ? "Tell customers" : emailedAt ? "Send the waiting emails" : "Email customers"}
          </button>
        ))}
    </div>
  );
}
