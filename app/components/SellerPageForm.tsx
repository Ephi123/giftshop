"use client";

import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";
import { compressImage } from "../admin/uploadPicture";
import { tKey } from "../lib/i18n";
import { sellerLimits, sellerLink, type SellerKind, type SellerPage } from "../lib/sellers";
import { CharacterCount, SubmitButton, readApiError } from "./form";
import { usePreferences } from "./Preferences";
import { SellerHeader } from "./Sellers";
import MesobLoader from "./MesobLoader";

type OwnPage = SellerPage & { id: string; name: string; type: string };

/** "My page" in My shop and My services: the owner's picture, background and description, as customers see them. */
export default function SellerPageForm({ kind, open }: {
  kind: SellerKind;
  /** Whether customers can open the page: once Mesob accepted the owner's papers. */
  open: boolean;
}) {
  const { t } = usePreferences();
  const address = kind === "shop" ? "/api/shop-owner/page" : "/api/service-owner/page";
  const [page, setPage] = useState<OwnPage | null>(null);
  const [busy, setBusy] = useState<"" | "photo" | "cover" | "saving">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch(address, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Your page could not be loaded.")));
      if (active) setPage(await response.json() as OwnPage);
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Your page could not be loaded."); });
    return () => { active = false; };
  }, [address]);

  const change = (changes: Partial<SellerPage>) => { setNotice(""); setPage((current) => current && { ...current, ...changes }); };

  async function pick(event: ChangeEvent<HTMLInputElement>, field: "photo" | "cover") {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    setBusy(field);
    try {
      change({ [field]: await compressImage(file) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The photo could not be added.");
    } finally {
      setBusy("");
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!page) return;
    setError("");
    setBusy("saving");
    try {
      const response = await fetch(address, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ about: page.about, photo: page.photo, cover: page.cover }),
      });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Your page could not be saved. Please try again.")));
      setPage(await response.json() as OwnPage);
      setNotice(tKey("Your page is saved."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your page could not be saved. Please try again.");
    } finally {
      setBusy("");
    }
  }

  async function copyLink() {
    if (!page) return;
    const link = new URL(sellerLink(page.id), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(link);
      setNotice(tKey("The link is copied."));
    } catch {
      window.prompt(t("Copy this link"), link);
    }
  }

  if (!page) return error ? <p className="portal-error" role="alert">{t(error)}</p> : <div className="orders-empty"><MesobLoader /></div>;

  const picture = (field: "photo" | "cover", add: string, replace: string, remove: string) => (
    <span className="seller-form-picture">
      <label className="button button-outline">
        {busy === field ? t("Adding…") : page[field] ? replace : add}
        <input type="file" accept="image/*" disabled={Boolean(busy)} onChange={(event) => void pick(event, field)} />
      </label>
      {page[field] && <button type="button" className="text-button" disabled={Boolean(busy)} onClick={() => change({ [field]: null })}>{remove}</button>}
    </span>
  );

  return (
    <form className="delivery-account-form service-form seller-form" onSubmit={(event) => void save(event)} noValidate>
      <h2>{t("My page")}</h2>
      <p className="service-hint">{t("This is the top of your page. Customers open it by tapping your name, and buy everything you sell there.")}</p>
      <SellerHeader seller={{ ...page, kind }} preview />
      <div className="seller-form-pictures">
        {picture("photo", t("Add a profile picture"), t("Change the profile picture"), t("Remove the profile picture"))}
        {picture("cover", t("Add a background"), t("Change the background"), t("Remove the background"))}
      </div>
      <label className="field-label">{t("About you")}
        <textarea value={page.about} rows={5} maxLength={sellerLimits.about} onChange={(event) => change({ about: event.target.value })}
          placeholder={t("Who you are, what you make or do, and what makes it special")} />
        <CharacterCount value={page.about} max={sellerLimits.about} />
      </label>
      <p className="service-hint">{t("To change your business name, contact Mesob.")}</p>
      {error && <p className="form-error form-error-banner" role="alert">{t(error)}</p>}
      {notice && <p className="admin-notice" role="status">{t(notice)}</p>}
      <div className="service-form-actions">
        <SubmitButton busy={busy === "saving"} disabled={Boolean(busy)} busyLabel={t("Saving…")}>{t("Save")}</SubmitButton>
        {open && <a className="button button-outline" href={sellerLink(page.id)}>{t("See my page")}</a>}
        {open && <button type="button" className="button button-outline" onClick={() => void copyLink()}>{t("Copy the link")}</button>}
      </div>
      {!open && <p className="service-hint">{t("Customers can open your page once Mesob checks your papers.")}</p>}
    </form>
  );
}
