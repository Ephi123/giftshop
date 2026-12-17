"use client";

import { saleBorders, saleLook, saleTemplateKeys, saleTemplates, type CustomLook, type SaleTemplate } from "../lib/saleTemplates";

type Look = { template: SaleTemplate; custom: CustomLook };

/** The looks a sale can have, each shown with its wish and percent; "My own" opens the border and colours. */
export default function SaleTemplatePicker({ look, wish, percent, onChange }: { look: Look; wish: string; percent: number; onChange: (change: Partial<Look>) => void }) {
  return (
    <>
      <div className="field-label" id="sale-template-label">Template</div>
      <div className="sale-templates" role="group" aria-labelledby="sale-template-label">
        {saleTemplateKeys.map((key) => {
          const shown = saleLook({ template: key, custom: look.custom });
          const { name, about } = key === "custom" ? { name: "My own", about: "Choose the border and colours" } : saleTemplates[key];
          return (
            <button type="button" key={key} aria-pressed={look.template === key} onClick={() => onChange({ template: key })}>
              <span className={`tilet-cloth ${shown.className}`} style={shown.style} aria-hidden="true">
                <span className="holiday-wish">{wish}</span>
                <span className="sale-card-percent">−{percent}%</span>
              </span>
              <span className="sale-template-name"><b>{name}</b> <small>{about}</small></span>
            </button>
          );
        })}
      </div>
      {look.template === "custom" && <OwnTemplate look={look.custom} onChange={(change) => onChange({ custom: { ...look.custom, ...change } })} />}
    </>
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
