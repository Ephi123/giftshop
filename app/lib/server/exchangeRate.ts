import { getDb } from "./db";

// USD → ETB from the National Bank of Ethiopia's daily indicative rates, the
// same feed that fills the table on https://nbe.gov.et/exchange/ .
// NBE publishes on working days only, so weekends and holidays use the last
// published day. Rates are kept in the exchange_rates table so a short NBE
// outage doesn't stop checkout.

export type NbeRate = {
  rateDate: string;
  buying: number;
  selling: number;
  weightedAverage: number;
  fetchedAt: string;
};

const defaultUrl = "https://api.nbe.gov.et/api/filter-exchange-rates";
const memoryTtlMs = 30 * 60 * 1000;
const maxAgeDays = 10;

const cache = globalThis as typeof globalThis & { mesboNbeRate?: { value: NbeRate; at: number } };

export function nbeRateType(): "buying" | "selling" | "weighted_average" {
  const value = (process.env.NBE_RATE_TYPE || "buying").trim().toLowerCase();
  return value === "selling" || value === "weighted_average" ? value : "buying";
}

export function pickRate(rate: NbeRate): number {
  const type = nbeRateType();
  return type === "selling" ? rate.selling : type === "weighted_average" ? rate.weightedAverage : rate.buying;
}

function addisDate(offsetDays = 0): string {
  const date = new Date(Date.now() - offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

type NbeRow = { buying?: string; selling?: string; weighted_average?: string; date?: string; currency?: { code?: string } };

async function fetchNbeDay(date: string): Promise<NbeRate | null> {
  const base = process.env.NBE_RATES_URL || defaultUrl;
  const url = `${base}${base.includes("?") ? "&" : "?"}date=${encodeURIComponent(date)}`;
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!response.ok) throw new Error(`NBE answered ${response.status}`);
  const body = await response.json() as { success?: boolean; data?: NbeRow[] };
  const usd = (body.data || []).find((row) => row.currency?.code === "USD");
  if (!usd) return null;
  const buying = Number(usd.buying);
  const selling = Number(usd.selling);
  const weightedAverage = Number(usd.weighted_average);
  if (![buying, selling, weightedAverage].every((value) => Number.isFinite(value) && value > 1 && value < 100_000)) {
    throw new Error("NBE returned an unexpected USD rate.");
  }
  return { rateDate: usd.date || date, buying, selling, weightedAverage, fetchedAt: new Date().toISOString() };
}

async function saveRate(rate: NbeRate) {
  await getDb().query(
    `INSERT INTO exchange_rates (rate_date, currency, buying, selling, weighted_average, source, fetched_at)
     VALUES ($1, 'USD', $2, $3, $4, 'NBE', now())
     ON CONFLICT (rate_date, currency) DO UPDATE
       SET buying = EXCLUDED.buying, selling = EXCLUDED.selling,
           weighted_average = EXCLUDED.weighted_average, fetched_at = now()`,
    [rate.rateDate, rate.buying, rate.selling, rate.weightedAverage],
  );
}

async function latestSavedRate(): Promise<NbeRate | null> {
  const result = await getDb().query<{ rate_date: string; buying: string; selling: string; weighted_average: string; fetched_at: Date }>(
    `SELECT to_char(rate_date, 'YYYY-MM-DD') AS rate_date, buying, selling, weighted_average, fetched_at
       FROM exchange_rates
      WHERE currency = 'USD' AND rate_date >= (now() AT TIME ZONE 'Africa/Addis_Ababa')::date - $1::int
      ORDER BY rate_date DESC LIMIT 1`,
    [maxAgeDays],
  );
  const row = result.rows[0];
  return row
    ? { rateDate: row.rate_date, buying: Number(row.buying), selling: Number(row.selling), weightedAverage: Number(row.weighted_average), fetchedAt: new Date(row.fetched_at).toISOString() }
    : null;
}

/** Today's NBE USD rate (or the last working day's). Returns null if none can be found. */
export async function getUsdRate(options: { refresh?: boolean } = {}): Promise<NbeRate | null> {
  if (!options.refresh && cache.mesboNbeRate && Date.now() - cache.mesboNbeRate.at < memoryTtlMs) {
    return cache.mesboNbeRate.value;
  }
  try {
    for (let back = 0; back < maxAgeDays; back += 1) {
      const rate = await fetchNbeDay(addisDate(back));
      if (rate) {
        cache.mesboNbeRate = { value: rate, at: Date.now() };
        await saveRate(rate).catch((error: unknown) => console.error("[mesbo] Saving NBE rate failed:", error instanceof Error ? error.message : error));
        return rate;
      }
    }
  } catch (error) {
    console.error("[mesbo] NBE rate fetch failed:", error instanceof Error ? error.message : error);
  }
  const saved = await latestSavedRate().catch(() => null);
  if (saved) cache.mesboNbeRate = { value: saved, at: Date.now() - memoryTtlMs + 5 * 60 * 1000 };
  return saved;
}
