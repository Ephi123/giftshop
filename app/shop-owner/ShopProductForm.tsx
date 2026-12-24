"use client";

import { useState } from "react";
import { usePreferences } from "../components/Preferences";
import ProductForm from "../components/ProductForm";
import { readApiError } from "../components/form";
import { type OwnerProduct, type ShopFees } from "../lib/shopOwners";
import { formatPrice } from "../lib/shop";

type Props = {
  /** The product being changed; null for a new one. */
  editing: OwnerProduct | null;
  fees: ShopFees;
  category: string;
  onSaved: () => void;
  onCancel: () => void;
};

/** A shop owner's product: the admin's product form, saved to their own shop and checked by Mesob. */
export default function ShopProductForm({ editing, fees, category, onSaved, onCancel }: Props) {
  const { t } = usePreferences();
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);

  return (
    <div className="shop-product-form">
      <ProductForm
        editing={editing?.details || null}
        fixedCategory={category}
        links={false}
        priceHint={(price) => price > 0
          ? t("You get {price} for each one sold. Customers see it with Mesob's percent on top, plus shipping at checkout.", { price: formatPrice(price) })
          : t("What you get for one. Customers see it with Mesob's percent on top, plus shipping at checkout.")}
        stockHint={t("How many you have now. You can change it any time without waiting for Mesob.")}
        saveLabel={t("Save")}
        onCancel={onCancel}
        onSave={async (product) => {
          const response = await fetch(editing ? `/api/shop-owner/products/${editing.id}` : "/api/shop-owner/products", {
            method: editing ? "PUT" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...product, isActive }),
          });
          if (!response.ok) throw new Error(await readApiError(response, "The product could not be saved."));
          onSaved();
        }}
      >
        <label className="service-show"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} /> {t("Show it to customers")}</label>
        <p className="service-hint">{editing
          ? t("If you change anything except the stock, Mesob checks the product first. Until then customers can't buy it.")
          : t("Mesob checks every new product first. You get a notification when customers can buy it.")}</p>
      </ProductForm>
    </div>
  );
}
