"use client";

import { useState, type ChangeEvent } from "react";
import ProductMedia from "../components/ProductMedia";
import { FieldHint } from "../components/form";
import { isVideoSource, productMediaLimits } from "../lib/productMedia";
import { isHttpUrl } from "../lib/validation";

// The pictures of a product: one main picture (shown on the shop) and up to three
// showing it from other sides. Each can be a photo, a GIF, a short video or a web link.

export const MAX_VIEWS = 3;
export const pictureFileTypes = "image/*,video/mp4,video/quicktime,video/webm";
const viewNames = ["Side", "Back", "Close-up"];

type Props = {
  main: string;
  views: string[];
  busy: boolean;
  /** The GIF made from these pictures (useTurnGif). */
  turnGif: { enoughPhotos: boolean; preview: string; failed: boolean };
  onChange: (pictures: { main: string; views: string[] }) => void;
  onFiles: (files: File[], slot: "main" | "view") => void;
};

export default function ProductPictures({ main, views, busy, turnGif, onChange, onFiles }: Props) {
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
      setLinkError("Enter a full link starting with https://");
      return;
    }
    if (url === main || views.includes(url)) {
      setLinkError("That picture is already added.");
      return;
    }
    onChange(main ? { main, views: [...views, url] } : { main: url, views });
    setLink("");
    setLinkError("");
  }

  const picture = (source: string, name: string) => (
    <ProductMedia src={source} alt={`${name} ${isVideoSource(source) ? "video" : "picture"}`} video="loop" />
  );

  return (
    <fieldset className="product-pictures" disabled={busy}>
      <legend>Pictures</legend>
      <div className="product-pictures-grid">
        <div className="product-picture main">
          {main ? (
            <>
              {picture(main, "Main")}
              <span className="product-picture-name">Main</span>
              <span className="product-picture-actions">
                <label>Change<input type="file" accept={pictureFileTypes} onChange={(event) => pickFiles(event, "main")} /></label>
                <button type="button" onClick={() => onChange({ main: "", views })}>Remove</button>
              </span>
            </>
          ) : (
            <label className="product-picture-add"><i aria-hidden="true">+</i><b>Main picture</b><small>Shown on the shop</small>
              <input type="file" accept={pictureFileTypes} onChange={(event) => pickFiles(event, "main")} />
            </label>
          )}
        </div>
        {views.map((view, index) => (
          <div className="product-picture" key={view}>
            {picture(view, `View ${index + 1}`)}
            <span className="product-picture-actions">
              <button type="button" title="Make this the main picture" aria-label={`Make view ${index + 1} the main picture`} onClick={() => onChange({ main: view, views: main ? views.map((other) => (other === view ? main : other)) : views.filter((other) => other !== view) })}>Main</button>
              <button type="button" title="Remove" aria-label={`Remove view ${index + 1}`} onClick={() => onChange({ main, views: views.filter((other) => other !== view) })}>×</button>
            </span>
          </div>
        ))}
        {viewNames.slice(views.length).map((name) => (
          <label className="product-picture product-picture-add" key={name}><i aria-hidden="true">+</i><b>{name}</b>
            <input type="file" accept={pictureFileTypes} multiple onChange={(event) => pickFiles(event, "view")} />
          </label>
        ))}
      </div>
      <FieldHint>
        Add one main picture, then 2 or 3 that show the product from other sides. Photos, GIFs (up to {productMediaLimits.gifBytes / 1024 / 1024} MB)
        or videos (up to {productMediaLimits.videoSeconds} seconds and {productMediaLimits.videoBytes / 1024 / 1024} MB).
      </FieldHint>
      {turnGif.enoughPhotos && (
        <div className="product-turn-gif" aria-live="polite">
          {turnGif.preview && <img src={turnGif.preview} alt="GIF of the product from every side" />}
          <p>
            {turnGif.preview
              ? <><b>GIF for customers.</b> Made from your photos. They can choose it on the product page.</>
              : turnGif.failed
                ? "No GIF could be made: the websites of these links don't let their pictures be used. Upload the photos from your device instead."
                : "Making a GIF from your photos…"}
          </p>
        </div>
      )}
      {!full && (
        <div className="product-picture-link">
          <input
            type="url"
            value={link}
            onChange={(event) => { setLink(event.target.value); setLinkError(""); }}
            onKeyDown={(event) => {
              // Enter adds the link; it must not save the product.
              if (event.key === "Enter") { event.preventDefault(); addLink(); }
            }}
            placeholder="Or paste a picture link: https://…"
            aria-label="Picture link"
            aria-invalid={linkError ? true : undefined}
          />
          <button type="button" className="text-button" onClick={addLink} disabled={!link.trim()}>Add link</button>
        </div>
      )}
      {linkError && <p className="form-error" role="alert">{linkError}</p>}
    </fieldset>
  );
}
