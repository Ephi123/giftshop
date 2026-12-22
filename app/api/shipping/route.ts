import { NextResponse } from "next/server";
import { requireAdmin } from "../../lib/server/access";
import { ensureSchema, getDb } from "../../lib/server/db";
import { loadShippingRates } from "../../lib/server/shipping";
import { validateShippingRates } from "../../lib/shipping";

// GET: the shipping prices, for the checkout (anyone). PUT: change them (admins).

export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json(await loadShippingRates(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The shipping prices could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const access = await requireAdmin("settings");
  if (!access.ok) return access.response;
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Shipping prices must be valid JSON." }, { status: 400 });
  }
  const checked = validateShippingRates(input);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const { rates } = checked;
  try {
    await ensureSchema();
    await getDb().query(
      `INSERT INTO shipping_settings (id, initial_price, price_per_km, latitude, longitude, sizes)
       VALUES (true, $1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE
         SET initial_price = $1, price_per_km = $2, latitude = $3, longitude = $4, sizes = $5, updated_at = now()`,
      [rates.initialPrice, rates.pricePerKm, rates.shop?.latitude ?? null, rates.shop?.longitude ?? null, JSON.stringify(rates.sizes ?? {})],
    );
    return NextResponse.json(rates);
  } catch {
    return NextResponse.json({ error: "The shipping prices could not be saved." }, { status: 500 });
  }
}
