"use client";

import { type ChangeEvent, useState } from "react";
import { usePreferences } from "./Preferences";
import { readApiError } from "./form";
import { compressImage } from "../admin/uploadPicture";
import { documentKinds, type DocumentKind, type OwnerDocuments } from "../lib/trust";

// A shop owner's or service owner's papers: their business licence and national ID, as a photo
// or a PDF. Mesbo checks them before the owner can add products or services, and before
// customers can buy or book them.

export type PapersFor = "shop" | "service";
const address: Record<PapersFor, string> = { shop: "/api/shop-owner/documents", service: "/api/service-owner/documents" };

const maxPdfBytes = 3_000_000;

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error("The file could not be read. Choose it again."));
  reader.readAsDataURL(file);
});

/** What the owner sees about their papers, at the top of their page and on the Papers tab. */
export function papersMessage(papers: OwnerDocuments, t: (text: string, values?: Record<string, string | number>) => string, kind: PapersFor = "shop") {
  if (papers.status === "approved") return `✓ ${t("Mesbo checked your papers.")}`;
  if (papers.status === "waiting") return `⏳ ${kind === "shop"
    ? t("Mesbo is checking your papers. You can add products once that's done.")
    : t("Mesbo is checking your papers. You can add services once that's done.")}`;
  if (papers.status === "not-approved") return `✗ ${t("Mesbo couldn't accept your papers: {note} Send them again.", { note: papers.note || "" })}`;
  return kind === "shop"
    ? t("Send your business licence and national ID. You can add products once Mesbo checks them.")
    : t("Send your business licence and national ID. You can add services once Mesbo checks them.");
}

export default function PapersView({ papers, kind = "shop", onSaved }: { papers: OwnerDocuments; kind?: PapersFor; onSaved: (next: OwnerDocuments, message: string) => void }) {
  const { t, lang } = usePreferences();
  const [busy, setBusy] = useState<DocumentKind | null>(null);
  const [error, setError] = useState("");
  const locked = papers.status === "approved";

  async function choose(paper: DocumentKind, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setBusy(paper);
    try {
      let data: string;
      if (file.type === "application/pdf") {
        if (file.size > maxPdfBytes) throw new Error("The PDF is too large: send one under 3 MB, or a photo instead.");
        data = await readAsDataUrl(file);
      } else if (file.type.startsWith("image/")) {
        data = await compressImage(file);
      } else {
        throw new Error("Send a photo (JPEG, PNG…) or a PDF.");
      }
      const response = await fetch(address[kind], {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: paper, fileName: file.name, data }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Your paper could not be saved. Please try again."));
      const next = await response.json() as OwnerDocuments;
      const label = documentKinds.find((item) => item.id === paper)!.label;
      onSaved(next, next.status === "waiting" && papers.status !== "waiting"
        ? t("Both papers sent. Mesbo checks them and tells you here.")
        : t("{paper} saved.", { paper: t(label) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your paper could not be saved. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="shop-papers" aria-label={t("Papers")}>
      <p className={`shop-papers-state state-${papers.status}`}>{papersMessage(papers, t, kind)}</p>
      <div className="shop-papers-grid">
        {documentKinds.map((item) => {
          const sent = papers.documents.find((document) => document.kind === item.id);
          return (
            <article className="shop-paper" key={item.id}>
              <h3>{t(item.label)}</h3>
              <p>{t(item.hint)}</p>
              {sent
                ? <p className="shop-paper-file">{sent.contentType === "application/pdf" ? "📄" : "🖼"} {sent.fileName} <small>{t("Sent {date}", { date: new Date(sent.uploadedAt).toLocaleDateString(lang === "am" ? "am-ET" : [], { dateStyle: "medium" }) })}</small></p>
                : <p className="shop-paper-file missing">{t("Not sent yet")}</p>}
              {!locked && (
                <label className={`button ${sent ? "button-outline" : "button-dark"} shop-paper-pick${busy ? " disabled" : ""}`}>
                  {busy === item.id ? t("Sending…") : sent ? t("Send a new one") : t("Choose a photo or PDF")}
                  <input type="file" accept="image/*,application/pdf" disabled={busy !== null} onChange={(event) => void choose(item.id, event)} />
                </label>
              )}
            </article>
          );
        })}
      </div>
      <small>{t("Take a clear photo in good light, with all four corners showing. Only Mesbo sees your papers; Google's AI takes a first look at your national ID to help Mesbo check it.")}</small>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
    </section>
  );
}
