import type { Pool, PoolClient } from "pg";
import { unitField, type SaleUnit } from "../units";

export type GiftItem = { name: string; image: string; quantity: number; unit?: SaleUnit; options: Record<string, string> };

/** The products in the gift's order, so the recipient sees what they're getting. */
export async function listGiftItems(db: Pool | PoolClient, giftId: string): Promise<GiftItem[]> {
  const result = await db.query<{ product_name: string; image_reference: string; quantity: number; sale_unit: string; selected_options: unknown }>(
    `SELECT items.product_name, items.image_reference, items.quantity, items.sale_unit, items.selected_options
       FROM gifts
       JOIN order_items items ON items.order_id = gifts.order_id
      WHERE gifts.id = $1
      ORDER BY items.unit_price DESC, items.product_name
      LIMIT 6`,
    [giftId],
  );
  return result.rows.map((row) => {
    const options: Record<string, string> = {};
    if (row.selected_options && typeof row.selected_options === "object" && !Array.isArray(row.selected_options)) {
      for (const [key, value] of Object.entries(row.selected_options as Record<string, unknown>)) {
        if (typeof value === "string") options[key] = value;
      }
    }
    // Only real image addresses: web URLs, site paths or inline images.
    const image = /^(https?:\/\/|\/|data:image\/)/i.test(row.image_reference || "") ? row.image_reference : "";
    return { name: row.product_name, image, quantity: Number(row.quantity) || 1, ...unitField(row.sale_unit), options };
  });
}
