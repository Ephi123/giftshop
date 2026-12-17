"use client";

import { useState, type ChangeEvent } from "react";
import ProductMedia from "../components/ProductMedia";
import { FieldHint } from "../components/form";
import { usePreferences } from "../components/Preferences";
import { tKey } from "../lib/i18n";
import { isVideoSource, productMediaLimits } from "../lib/productMedia";
import { isHttpUrl } from "../lib/validation";

// The pictures of a product: one main picture (shown on the shop) and up to five
// showing it from other sides. Each can be a photo, a GIF, a short video or (admins) a web link.

export const MAX_VIEWS = 5;
export const pictureFileTypes = "image/*,video/mp4,video/quicktime,video/webm";
const viewNames = [tKey("Side"), tKey("Back side"), tKey("Close-up"), tKey("Other side"), tKey("In use")];

type Props = {
  main: string;
  views: string[];
  busy: boolean;
  /** Whether a link to another website is allowed. */
  links: boolean;
  /** The GIF made from these pictures (useTurnGif). */
  turnGif: { enoughPhotos: boolean; preview: string; failed: boolean };
  onChange: (pictures: { main: string; views: string[] }) => void;
  onFiles: (files: File[], slot: "main" | "view") => void;
};

export default function ProductPictures({ main, views, busy, links, turnGif, onChange, onFiles }: Props) {
  const { t } = usePreferences();
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const full = Boolean(main) && views.length >= MAX_VIEWS;

  function pickFiles(event: ChangeEvent<HTMLInputElement>, slot: "main" | "view") {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (files.length) onFiles(files, slot);
  }

  function addLink() {
    const url = link.trim();
    if (!isHttpUrl(url)) {
      setLinkError(tKey("Enter a full link starting with https://"));
      return;
    }
    if (url === main || views.includes(url)) {
      setLinkError(tKey("That picture is already added."));
      return;
    }
    onChange(main ? { main, views: [...views, url] } : { main: url, views });
    setLink("");
    setLinkError("");
  }

  const picture = (source: string, name: string) => (
    <ProductMedia src={source} alt={name} video="loop" />
  );

  return (
    <fieldset className="product-pictures" disabled={busy}>
      <legend>{t("Pictures")}</legend>
      <div className="product-pictures-grid">
        <div className="product-picture main">
          {main ? (
            <>
              {picture(main, t("Main picture"))}
              <span className="product-picture-name">{t("Main picture")}</span>
              <span className="product-picture-actions">
                <label>{t("Change")}<input type="file" accept={pictureFileTypes} onChange={(event) => pickFiles(event, "main")} /></label>
                <button type="button" onClick={() => onChange({ main: "", views })}>{t("Remove")}</button>
              </span>
            </>
          ) : (
            <label className="product-picture-add"><i aria-hidden="true">+</i><b>{t("Main picture")}</b><small>{t("Shown on the shop")}</small>
              <input type="file" accept={pictureFileTypes} onChange={(event) => pickFiles(event, "main")} />
            </label>
          )}
        </div>
        {views.map((view, index) => (
          <div className="product-picture" key={view}>
            {picture(view, t("Photo {number}", { number: index + 1 }))}
            <span className="product-picture-actions">
              <button type="button" aria-label={t("Make picture {number} the main picture", { number: index + 1 })} onClick={() => onChange({ main: view, views: main ? views.map((other) => (other === view ? main : other)) : views.filter((other) => other !== view) })}>{t("Make main")}</button>
              <button type="button" aria-label={t("Remove picture {number}", { number: index + 1 })} onClick={() => onChange({ main, views: views.filter((other) => other !== view) })}>×</button>
            </span>
          </div>
        ))}
        {viewNames.slice(views.length).map((name) => (
          <label className="product-picture product-picture-add" key={name}><i aria-hidden="true">+</i><b>{t(name)}</b>
            <input type="file" accept={pictureFileTypes} multiple onChange={(event) => pickFiles(event, "view")} />
          </label>
        ))}
      </div>
      <FieldHint>
        {t("Add one main picture, then some that show the product from other sides. Photos, GIFs (up to {gif} MB) or videos (up to {seconds} seconds and {video} MB).", {
          gif: productMediaLimits.gifBytes / 1024 / 1024, seconds: productMediaLimits.videoSeconds, video: productMediaLimits.videoBytes / 1024 / 1024,
        })}
      </FieldHint>
      {turnGif.enoughPhotos && (
        <div className="product-turn-gif" aria-live="polite">
          {turnGif.preview && <img src={turnGif.preview} alt="" />}
          <p>
            {turnGif.preview
              ? t("This moving picture is made from your photos. Customers can choose it on the product page.")
              : turnGif.failed
                ? t("No moving picture could be made from these pictures. Upload the photos from your device instead.")
                : t("Making a moving picture from your photos…")}
          </p>
        </div>
      )}
      {links && !full && (
        <div className="product-picture-link">
          <input
            type="url"
            value={link}
            onChange={(event) => { setLink(event.target.value); setLinkError(""); }}
            onKeyDown={(event) => {
              // Enter adds the link; it must not save the product.
              if (event.key === "Enter") { event.preventDefault(); addLink(); }
            }}
            placeholder={t("Or paste a picture link: https://…")}
            aria-label={t("Picture link")}
            aria-invalid={linkError ? true : undefined}
          />
          <button type="button" className="text-button" onClick={addLink} disabled={!link.trim()}>{t("Add link")}</button>
        </div>
      )}
      {linkError && <p className="form-error" role="alert">{t(linkError)}</p>}
    </fieldset>
  );
}
