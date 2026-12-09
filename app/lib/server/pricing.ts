import type { Pricing } from "../money";
import { getUsdRate, nbeRateType, pickRate } from "./exchangeRate";

// Where is the buyer? Hosting platforms add the visitor's country to each
// request: Cloudflare (cf-ipcountry), Vercel (x-vercel-ip-country), CloudFront
// (cloudfront-viewer-country), Google App Engine (x-appengine-country) or a
// custom header (GEO_COUNTRY_HEADER). Without one, DEFAULT_BUYER_COUNTRY (ET)
// is used, so everyone pays in birr.

const knownHeaders = ["cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-appengine-country", "x-country-code"];

export function buyerCountry(headers: Headers): string | null {
  const custom = process.env.GEO_COUNTRY_HEADER?.trim().toLowerCase();
  for (const name of custom ? [custom, ...knownHeaders] : knownHeaders) {
    const value = headers.get(name)?.trim().toUpperCase();
    // XX / T1 are "unknown" and "Tor" on Cloudflare.
    if (value && /^[A-Z]{2}$/.test(value) && value !== "XX" && value !== "T1") return value;
  }
  const fallback = (process.env.DEFAULT_BUYER_COUNTRY || "ET").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(fallback) ? fallback : null;
}

export async function pricingFor(headers: Headers): Promise<Pricing> {
  const country = buyerCountry(headers);
  if (!country || country === "ET") {
    return { currency: "ETB", country: country || null, etbPerUsd: null, rateDate: null, rateType: null };
  }
  const rate = await getUsdRate();
  if (!rate) {
    // Never guess a rate: fall back to birr and say so.
    return { currency: "ETB", country, etbPerUsd: null, rateDate: null, rateType: null, rateUnavailable: true };
  }
  return { currency: "USD", country, etbPerUsd: pickRate(rate), rateDate: rate.rateDate, rateType: nbeRateType() };
}
