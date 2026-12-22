import { noShipping, type ShippingRates } from "../shipping";
import { getDb } from "./db";

/** The prices set in Admin → Shipping; free shipping until an admin sets them. */
export async function loadShippingRates(): Promise<ShippingRates> {
  const result = await getDb().query<{ initial_price: number; price_per_km: number; latitude: number | null; longitude: number | null; sizes: ShippingRates["sizes"] | null }>(
    "SELECT initial_price::float8 AS initial_price, price_per_km::float8 AS price_per_km, latitude, longitude, sizes FROM shipping_settings",
  );
  const row = result.rows[0];
  if (!row) return noShipping;
  return {
    initialPrice: row.initial_price,
    pricePerKm: row.price_per_km,
    shop: row.latitude !== null && row.longitude !== null ? { latitude: row.latitude, longitude: row.longitude } : null,
    sizes: row.sizes ?? {},
  };
}
