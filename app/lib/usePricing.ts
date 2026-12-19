"use client";

import { useEffect, useState } from "react";
import { birrPricing, formatForBuyer, formatMoney, type Pricing } from "./money";
import { isPaymentMethod, type PaymentMethod } from "./paymentMethods";
import { usePreferences } from "../components/Preferences";

export type ClientPricing = Pricing & {
  onlinePayment: boolean;
  /** How this customer can pay, the default first (Payo, then Chapa, in Ethiopia; Chapa abroad). */
  paymentMethods: PaymentMethod[];
  /** Chapa's fee (percent) when a customer in Ethiopia chooses Chapa. */
  chapaFeePercent: number;
  loaded: boolean;
};

let request: Promise<ClientPricing> | null = null;
const fallback: ClientPricing = { ...birrPricing, onlinePayment: false, paymentMethods: [], chapaFeePercent: 0, loaded: false };

function loadPricing(): Promise<ClientPricing> {
  if (!request) {
    request = fetch("/api/pricing", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("pricing"))))
      .then((value: Pricing & { onlinePayment?: boolean; paymentMethods?: unknown; chapaFeePercent?: unknown }) => ({
        ...value,
        onlinePayment: Boolean(value.onlinePayment),
        paymentMethods: Array.isArray(value.paymentMethods) ? value.paymentMethods.filter(isPaymentMethod) : [],
        chapaFeePercent: Number(value.chapaFeePercent) || 0,
        loaded: true,
      }))
      .catch(() => {
        request = null;
        return { ...fallback, loaded: true };
      });
  }
  return request;
}

/** The buyer's currency (ETB in Ethiopia, USD abroad) and a price formatter for birr amounts. */
export function usePricing() {
  const { t, lang } = usePreferences();
  const [pricing, setPricing] = useState<ClientPricing>(fallback);
  useEffect(() => {
    let active = true;
    void loadPricing().then((value) => {
      if (active) setPricing(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return {
    pricing,
    price: (amountEtb: number) => formatForBuyer(amountEtb, pricing),
    rateNote: pricing.currency === "USD" && pricing.etbPerUsd
      ? t("Prices in US dollars at the National Bank of Ethiopia rate: 1 USD = {rate}{date}.", {
          rate: formatMoney(pricing.etbPerUsd, "ETB"),
          date: pricing.rateDate ? ` (${new Date(`${pricing.rateDate}T12:00:00Z`).toLocaleDateString(lang === "am" ? "am-ET" : [], { day: "numeric", month: "short", year: "numeric" })})` : "",
        })
      : "",
  };
}
