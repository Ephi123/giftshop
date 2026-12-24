"use client";

import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";
import { compressImage } from "../admin/uploadPicture";
import { tKey } from "../lib/i18n";
import { sellerLimits, sellerLink, type SellerKind, type SellerPage } from "../lib/sellers";
import { normalizeUsername, usernameLimits, usernameProblem } from "../lib/usernames";
import { CharacterCount, SubmitButton, readApiError } from "./form";
import { usePreferences } from "./Preferences";
import { SellerHeader } from "./Sellers";
import MesobLoader from "./MesobLoader";

type OwnPage = SellerPage & { id: string; name: string; type: string; username: string | null; usernameChangeAfter: string | null };
type NameCheck = { state: "" | "checking" | "free" | "bad"; problem?: string };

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
  const [username, setUsername] = useState("");
  const [nameCheck, setNameCheck] = useState<NameCheck>({ state: "" });

  useEffect(() => {
    let active = true;
    (async () => {
      const response = await fetch(address, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Your page could not be loaded.")));
      if (active) { const loaded = await response.json() as OwnPage; setPage(loaded); setUsername(loaded.username ?? ""); }
    })().catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Your page could not be loaded."); });
    return () => { active = false; };
  }, [address]);

  // While the owner types a new username: is it allowed, and is it free?
  const typed = normalizeUsername(username);
  const usernameChanged = Boolean(page) && typed !== (page?.username ?? "");
  useEffect(() => {
    if (!usernameChanged) { setNameCheck({ state: "" }); return; }
    const problem = usernameProblem(typed);
    if (problem) { setNameCheck({ state: "bad", problem }); return; }
    setNameCheck({ state: "checking" });
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/seller-username?kind=${kind}&name=${encodeURIComponent(typed)}`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          const answer = await response.json().catch(() => ({})) as { available?: boolean; problem?: string; error?: string };
          setNameCheck(answer.available ? { state: "free" } : { state: "bad", problem: answer.problem || answer.error || "That username can't be checked now." });
        })
        .catch(() => {});
    }, 400);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [typed, usernameChanged, kind]);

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
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ about: page.about, photo: page.photo, cover: page.cover, ...(usernameChanged ? { username: typed } : {}) }),
      });
      if (!response.ok) throw new Error(await readApiError(response, tKey("Your page could not be saved. Please try again.")));
      const saved = await response.json() as OwnPage;
      setPage(saved);
      setUsername(saved.username ?? "");
      setNotice(tKey("Your page is saved."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your page could not be saved. Please try again.");
    } finally {
      setBusy("");
    }
  }

  async function copyLink() {
    if (!page) return;
    const link = new URL(sellerLink(page.id, page.username), window.location.origin).href;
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
      <SellerHeader seller={{ ...page, kind, username: typed && !usernameProblem(typed) ? typed : page.username }} preview />
      <label className="field-label username-field">{t("Your username")}
        <span className="username-input">
          <span aria-hidden="true">@</span>
          <input value={username} maxLength={usernameLimits.max + 1} autoCapitalize="none" autoCorrect="off" spellCheck={false}
            disabled={Boolean(page.usernameChangeAfter)} onChange={(event) => { setNotice(""); setUsername(event.target.value.replace(/\s+/g, "")); }}
            placeholder="abebe.crafts" aria-describedby="username-help" />
        </span>
      </label>
      <p id="username-help" className={`service-hint username-help ${nameCheck.state}`} aria-live="polite">
        {page.usernameChangeAfter
          ? t("You can change your username again on {date}.", { date: new Date(page.usernameChangeAfter).toLocaleDateString(undefined, { day: "numeric", month: "long" }) })
          : nameCheck.state === "checking" ? t("Checking…")
          : nameCheck.state === "free" ? `✓ ${t("@{name} is free.", { name: typed })}`
          : nameCheck.state === "bad" && nameCheck.problem ? t(nameCheck.problem)
          : t("Like on Instagram or Telegram: customers find you by it, and your link is {link}.", { link: `${typeof window === "undefined" ? "" : window.location.host}/@${page.username ?? typed}` })}
      </p>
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
        <SubmitButton busy={busy === "saving"} disabled={Boolean(busy) || (usernameChanged && nameCheck.state !== "free")} busyLabel={t("Saving…")}>{t("Save")}</SubmitButton>
        {open && <a className="button button-outline" href={sellerLink(page.id, page.username)}>{t("See my page")}</a>}
        {open && <button type="button" className="button button-outline" onClick={() => void copyLink()}>{t("Copy the link")}</button>}
      </div>
      {!open && <p className="service-hint">{t("Customers can open your page once Mesob checks your papers.")}</p>}
    </form>
  );
}
