"use client";

import { useState } from "react";
import { compressImage } from "../admin/uploadPicture";
import { usePreferences } from "./Preferences";

/** One picture from the person's device, made smaller before it is sent; the form says what went wrong. */
export default function PictureField({ value, label, onChange, onError }: {
  value: string;
  label: string;
  onChange: (picture: string) => void;
  onError: (message: string) => void;
}) {
  const { t } = usePreferences();
  const [busy, setBusy] = useState(false);
  return (
    <div className="picture-field">
      {value && <img src={value} alt="" />}
      <span className="seller-form-picture">
        <label className="button button-outline">
          {busy ? t("Adding…") : value ? t("Change the picture") : label}
          <input type="file" accept="image/*" disabled={busy} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            onError("");
            setBusy(true);
            compressImage(file).then(onChange)
              .catch((cause: unknown) => onError(cause instanceof Error ? cause.message : "The photo could not be added."))
              .finally(() => setBusy(false));
          }} />
        </label>
        {value && <button type="button" className="text-button" disabled={busy} onClick={() => onChange("")}>{t("Remove the picture")}</button>}
      </span>
    </div>
  );
}
