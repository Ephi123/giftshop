import { randomBytes, randomUUID, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { requireRoles } from "../../lib/server/access";
import { isGiftRecord } from "../../lib/gifts";
import { formatGiftCode } from "../../lib/giftCode";
import { publicSiteUrl } from "../../lib/giftLink";
import { newGiftCode } from "../../lib/server/giftCode";
import { sendSms } from "../../lib/server/sms";
import { ensureSchema, getDb } from "../../lib/server/db";
import { normalizePhone } from "../../lib/server/accounts";
import { firstError, hasErrors, limits, validateDelivery, validateGiftMessage } from "../../lib/validation";
import type { GiftReply, ShopOrder } from "../../lib/shop";

const scrypt = promisify(scryptCallback);

type OrderRequest = {
  items?: unknown;
  delivery?: unknown;
  gift?: unknown;
};

type RequestedItem = {
  productId: string;
  quantity: number;
  options: Record<string, string>;
};

type DeliveryInput = {
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
};

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === "object" && value !== null && !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string");
}

function parseItems(value: unknown): RequestedItem[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) return null;
  const items: RequestedItem[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) return null;
    const record = item as Record<string, unknown>;
    if (
      typeof record.productId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(record.productId) ||
      typeof record.quantity !== "number" ||
      !Number.isInteger(record.quantity) ||
      record.quantity < 1 ||
      !isStringRecord(record.options)
    ) {
      return null;
    }
    items.push({
      productId: record.productId,
      quantity: record.quantity,
      options: record.options,
    });
  }
  return items;
}

function parseDelivery(value: unknown): { delivery: DeliveryInput } | { error: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { error: "Add the recipient's delivery details." };
  }
  const record = value as Record<string, unknown>;
  const keys: (keyof DeliveryInput)[] = [
    "recipientName", "phone", "addressLine1", "addressLine2",
    "city", "region", "postalCode", "country",
  ];
  const delivery = Object.fromEntries(
    keys.map((key) => [key, typeof record[key] === "string" ? String(record[key]).trim() : ""]),
  ) as DeliveryInput;
  const errors = validateDelivery(delivery);
  if (hasErrors(errors)) return { error: firstError(errors) };
  delivery.phone = normalizePhone(delivery.phone);
  return { delivery };
}

async function hashGiftPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

export async function GET() {
  const access = await requireRoles("admin", "delivery", "customer");
  if (!access.ok) return access.response;
  const { session } = access;
  const isAdmin = session.user.roles.includes("admin");
  const isDriver = session.user.roles.includes("delivery");
  const filters = [];
  if (isDriver) {
    filters.push(
      `orders.delivery_person_id = $1
       AND EXISTS (
         SELECT 1 FROM delivery_profiles
          WHERE delivery_profiles.user_id = orders.delivery_person_id
            AND delivery_profiles.active = true
       )`,
    );
  }
  if (session.user.roles.includes("customer")) {
    filters.push("orders.customer_id = $1");
  }
  const filter = isAdmin ? "" : `WHERE (${filters.join(" OR ")})`;
  try {
    await ensureSchema();
    const orderResult = await getDb().query(
      `SELECT orders.id::text, orders.order_number, orders.status, orders.placed_at,
              orders.tracking_number, orders.customer_id::text, users.display_name,
              orders.delivery_person_id::text AS delivery_person_id,
              profiles.email, profiles.phone_e164,
              COALESCE((
                SELECT auth_identities.provider::text
                  FROM auth_identities
                 WHERE auth_identities.user_id = orders.customer_id
                 ORDER BY CASE WHEN auth_identities.provider = 'google' THEN 0 ELSE 1 END
                 LIMIT 1
              ), 'phone') AS provider,
              deliveries.recipient_name, deliveries.phone AS recipient_phone,
              deliveries.address_line_1, deliveries.address_line_2, deliveries.city,
              deliveries.region, deliveries.postal_code, deliveries.country,
              gifts.id::text AS gift_id, gifts.recipient_name AS gift_recipient_name,
              gifts.note AS gift_note, gifts.unlock_at AS gift_unlock_at,
              gifts.media_type AS gift_media_type, gifts.media_file_name AS gift_media_name,
              gifts.opened_at AS gift_opened_at, gifts.message_code AS gift_message_code,
              gifts.recipient_notified_at AS gift_recipient_notified_at
         FROM orders
         JOIN app_users users ON users.id = orders.customer_id
         JOIN customer_profiles profiles ON profiles.user_id = orders.customer_id
         LEFT JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
         LEFT JOIN gifts ON gifts.order_id = orders.id
         ${filter}
        ORDER BY orders.placed_at DESC`,
      isAdmin ? [] : [session.user.id],
    );
    if (orderResult.rows.length === 0) return NextResponse.json([]);

    const orderIds = orderResult.rows.map((row) => row.id);
    const itemResult = await getDb().query(
      `SELECT order_id::text, product_id::text AS id, product_name AS name,
              unit_price::float8 AS price, quantity, image_reference AS image,
              selected_options AS options
         FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY created_at`,
      [orderIds],
    );
    const itemsByOrder = new Map<string, ShopOrder["items"]>();
    for (const item of itemResult.rows) {
      const current = itemsByOrder.get(item.order_id) || [];
      current.push({
        id: item.id || "",
        name: item.name,
        price: Number(item.price),
        quantity: Number(item.quantity),
        image: item.image,
        options: item.options,
      });
      itemsByOrder.set(item.order_id, current);
    }
    const giftIds = orderResult.rows.map((row) => row.gift_id).filter(Boolean);
    const repliesByGift = new Map<string, GiftReply[]>();
    if (giftIds.length) {
      const replyResult = await getDb().query(
        `SELECT id::text, gift_id::text, media_type, note, created_at, seen_at
           FROM gift_replies WHERE gift_id = ANY($1::uuid[]) ORDER BY created_at`,
        [giftIds],
      );
      for (const reply of replyResult.rows) {
        const current = repliesByGift.get(reply.gift_id) || [];
        current.push({
          id: reply.id,
          mediaType: reply.media_type,
          note: reply.note,
          createdAt: new Date(reply.created_at).toISOString(),
          seen: Boolean(reply.seen_at),
        });
        repliesByGift.set(reply.gift_id, current);
      }
    }
    const orders: ShopOrder[] = orderResult.rows.map((row) => ({
      id: row.id,
      orderNumber: row.order_number,
      placedAt: new Date(row.placed_at).toISOString(),
      customer: {
        id: row.customer_id,
        name: row.display_name,
        ...(row.email ? { email: row.email } : {}),
        ...(row.phone_e164 ? { phone: row.phone_e164 } : {}),
        provider: row.provider,
      },
      ...(row.recipient_name ? {
        delivery: {
          recipientName: row.recipient_name,
          phone: row.recipient_phone,
          addressLine1: row.address_line_1,
          addressLine2: row.address_line_2 || "",
          city: row.city,
          region: row.region,
          postalCode: row.postal_code,
          country: row.country,
        },
      } : {}),
      ...(row.gift_id ? { giftId: row.gift_id } : {}),
      ...(row.gift_opened_at ? { giftOpenedAt: new Date(row.gift_opened_at).toISOString() } : {}),
      ...(row.gift_message_code ? { giftMessageCode: formatGiftCode(row.gift_message_code) } : {}),
      ...(row.gift_recipient_notified_at ? { giftRecipientNotifiedAt: new Date(row.gift_recipient_notified_at).toISOString() } : {}),
      ...(row.gift_id && repliesByGift.has(row.gift_id) ? { giftReplyCount: repliesByGift.get(row.gift_id)!.length } : {}),
      ...(row.gift_id && session.user.roles.includes("customer") ? {
        gift: {
          id: row.gift_id,
          recipient: row.gift_recipient_name,
          note: row.gift_note,
          unlockAt: new Date(row.gift_unlock_at).toISOString(),
          mediaType: row.gift_media_type,
          mediaName: row.gift_media_name,
          replies: repliesByGift.get(row.gift_id) || [],
        },
      } : {}),
      ...(row.delivery_person_id ? { deliveryPersonId: row.delivery_person_id } : {}),
      items: itemsByOrder.get(row.id) || [],
      status: `${row.status[0].toUpperCase()}${row.status.slice(1)}` as ShopOrder["status"],
      trackingNumber: row.tracking_number || "",
    }));
    return NextResponse.json(orders);
  } catch {
    return NextResponse.json({ error: "Orders could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireRoles("customer");
  if (!access.ok) return access.response;
  const { session } = access;
  if (!session.user.phoneVerified) {
    return NextResponse.json(
      { error: "Sign in with a verified customer account before placing an order." },
      { status: 403 },
    );
  }

  let body: OrderRequest;
  try {
    body = (await request.json()) as OrderRequest;
  } catch {
    return NextResponse.json({ error: "Order details must be valid JSON." }, { status: 400 });
  }
  const items = parseItems(body.items);
  if (!items) {
    return NextResponse.json({ error: "Your bag is empty or contains an invalid item." }, { status: 400 });
  }
  const parsedDelivery = parseDelivery(body.delivery);
  if ("error" in parsedDelivery) {
    return NextResponse.json({ error: parsedDelivery.error }, { status: 400 });
  }
  const { delivery } = parsedDelivery;
  const gift = body.gift === undefined || body.gift === null ? null : body.gift;
  if (gift !== null && !isGiftRecord(gift)) {
    return NextResponse.json({ error: "The attached gift message is incomplete." }, { status: 400 });
  }
  if (gift && gift.mediaData.length > Math.ceil(limits.giftMediaBytes * 1.37) + 200) {
    return NextResponse.json({ error: "The attached video or audio is larger than 2 MB." }, { status: 413 });
  }
  if (gift) {
    const giftErrors = validateGiftMessage({
      note: gift.note,
      password: gift.password,
      unlockAt: gift.unlockAt,
      requireMedia: false,
    });
    if (hasErrors(giftErrors)) {
      return NextResponse.json({ error: firstError(giftErrors) }, { status: 400 });
    }
    gift.note = gift.note.trim();
    gift.mediaName = gift.mediaName.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 120) || "gift-message";
  }
  const giftContentType = gift?.mediaData.match(/^data:((?:video|audio)\/[a-z0-9.+-]+);base64,/i)?.[1];
  if (gift && !giftContentType?.toLowerCase().startsWith(`${gift.mediaType}/`)) {
    return NextResponse.json({ error: "The attached gift media format is invalid." }, { status: 400 });
  }

  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
  }
  await ensureSchema();
  const client = await getDb().connect();
  let orderId = "";
  let giftId: string | undefined;
  let giftCode: string | undefined;
  let orderNumber = "";
  try {
    await client.query("BEGIN");
    const productResult = await client.query(
      `SELECT products.id::text, products.name, products.price::float8 AS price,
              products.stock_quantity, products.is_active,
              (SELECT image_url FROM product_images
                WHERE product_id = products.id AND color_option_id IS NULL
                ORDER BY is_primary DESC, position LIMIT 1) AS image
         FROM products
        WHERE products.id = ANY($1::uuid[])
        FOR UPDATE`,
      [[...quantities.keys()]],
    );
    const products = new Map(productResult.rows.map((product) => [product.id, product]));
    for (const [productId, quantity] of quantities) {
      const product = products.get(productId);
      if (!product || !product.is_active) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: "A gift in your bag is no longer available." }, { status: 409 });
      }
      if (quantity > product.stock_quantity) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: product.stock_quantity === 0
            ? `${product.name} has sold out.`
            : `Only ${product.stock_quantity} ${product.name} remain in stock.` },
          { status: 409 },
        );
      }
    }

    for (const item of items) {
      const product = products.get(item.productId);
      if (!product) continue;
      if (item.options.Color) {
        const color = await client.query(
          "SELECT 1 FROM product_color_options WHERE product_id = $1 AND name = $2",
          [item.productId, item.options.Color],
        );
        if (!color.rowCount) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: `${product.name} color selection is unavailable.` }, { status: 400 });
        }
      }
      if (item.options.Size) {
        const size = await client.query(
          "SELECT 1 FROM product_size_options WHERE product_id = $1 AND name = $2",
          [item.productId, item.options.Size],
        );
        if (!size.rowCount) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: `${product.name} size selection is unavailable.` }, { status: 400 });
        }
      }
    }

    const subtotal = items.reduce((sum, item) => {
      const product = products.get(item.productId);
      return sum + (product ? Number(product.price) * item.quantity : 0);
    }, 0);
    orderId = randomUUID();
    giftId = gift ? randomUUID() : undefined;
    orderNumber = `MB-${Date.now().toString().slice(-8)}-${randomBytes(2).toString("hex").toUpperCase()}`;
    await client.query(
      `INSERT INTO orders (id, customer_id, order_number, status, subtotal)
       VALUES ($1, $2, $3, 'placed', $4)`,
      [orderId, session.user.id, orderNumber, subtotal],
    );
    await client.query(
      `INSERT INTO order_deliveries
         (order_id, recipient_name, phone, address_line_1, address_line_2, city, region, postal_code, country)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        orderId, delivery.recipientName, delivery.phone, delivery.addressLine1,
        delivery.addressLine2, delivery.city, delivery.region, delivery.postalCode,
        delivery.country,
      ],
    );
    for (const item of items) {
      const product = products.get(item.productId);
      if (!product) continue;
      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, product_name, unit_price, quantity, image_reference, selected_options)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          orderId, item.productId, product.name, product.price, item.quantity,
          product.image || "", JSON.stringify(item.options),
        ],
      );
    }
    for (const [productId, quantity] of quantities) {
      await client.query(
        "UPDATE products SET stock_quantity = stock_quantity - $2 WHERE id = $1",
        [productId, quantity],
      );
    }
    if (gift && giftId) {
      const passwordHash = await hashGiftPassword(gift.password);
      const mediaBase64 = gift.mediaData.split(",", 2)[1] || "";
      const mediaSize = Buffer.from(mediaBase64, "base64").length;
      if (!mediaSize || mediaSize > limits.giftMediaBytes) throw new Error("Attached media data is invalid.");
      // A fresh code is checked first; 32^8 codes make a clash very unlikely.
      for (let attempt = 0; attempt < 5 && !giftCode; attempt += 1) {
        const candidate = newGiftCode();
        const taken = await client.query("SELECT 1 FROM gifts WHERE message_code = $1", [candidate]);
        if (!taken.rowCount) giftCode = candidate;
      }
      if (!giftCode) throw new Error("Could not create a gift message code.");
      await client.query(
        `INSERT INTO gifts
           (id, order_id, recipient_name, note, password_hash, unlock_at, media_type, media_content_type,
            media_file_name, media_storage_key, media_data_base64, media_size_bytes, message_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          giftId, orderId, delivery.recipientName, gift.note, passwordHash,
          gift.unlockAt, gift.mediaType, giftContentType, gift.mediaName, `postgres:${giftId}`,
          mediaBase64, mediaSize, giftCode,
        ],
      );
    }
    // A notification must never block an order: isolate it in a savepoint.
    await client.query("SAVEPOINT order_notification");
    try {
      await client.query(
        `INSERT INTO user_notifications (recipient_role, order_id, event_type, message)
         VALUES ('admin', $1, 'order_placed', $2)`,
        [
          orderId,
          `New order ${orderNumber} for ${delivery.recipientName} in ${delivery.city}${gift ? " — includes a gift message QR to print" : ""}.`,
        ],
      );
      await client.query("RELEASE SAVEPOINT order_notification");
    } catch (notificationError) {
      await client.query("ROLLBACK TO SAVEPOINT order_notification");
      console.error("[mesbo] New-order notification skipped:", notificationError instanceof Error ? notificationError.message : notificationError);
    }
    await client.query("COMMIT");
  } catch (orderError) {
    await client.query("ROLLBACK");
    console.error("[mesbo] Order could not be saved:", orderError instanceof Error ? orderError.message : orderError);
    return NextResponse.json({ error: "Your order couldn't be saved. Please try again in a moment." }, { status: 500 });
  } finally {
    client.release();
  }

  // Tell the recipient a gift is on its way, with the message code and the
  // scanner link. Sent after the order is saved; an SMS failure never undoes it.
  let recipientNotified = false;
  if (gift && giftId && giftCode && gift.notifyRecipient !== false) {
    const sender = (session.user.name || "").trim().split(/\s+/)[0] || "Someone";
    const recipient = delivery.recipientName.trim().split(/\s+/)[0] || "there";
    const site = publicSiteUrl(process.env.AUTH_URL || new URL(request.url).origin);
    try {
      await sendSms(
        delivery.phone,
        `Mesbo: Hi ${recipient}, ${sender} is sending you a gift with a private message. It will arrive soon. ` +
        `Your message code: ${formatGiftCode(giftCode)}. When it arrives, scan its QR code here: ${site}/scan`,
      );
      await getDb().query("UPDATE gifts SET recipient_notified_at = now() WHERE id = $1", [giftId]);
      recipientNotified = true;
    } catch (smsError) {
      console.error("[mesbo] Gift-coming SMS failed:", smsError instanceof Error ? smsError.message : smsError);
    }
  }
  return NextResponse.json(
    { id: orderId, orderNumber, giftId, ...(giftCode ? { messageCode: formatGiftCode(giftCode), recipientNotified } : {}) },
    { status: 201 },
  );
}
