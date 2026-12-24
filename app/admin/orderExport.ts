import type { ShopOrder } from "../lib/shop";
import { formatQuantity, lineTotal } from "../lib/units";

// Admin → Orders: the orders on screen as a spreadsheet (CSV, opens in Excel), or printed (or saved as
// a PDF) as a packing list: how many of each product to prepare, then each order with its address.

export type OrderGroup = "open" | "to_ship" | "Placed" | "Processing" | "Shipped" | "Delivered" | "pending" | "cancelled" | "all";

export const orderGroups: { value: OrderGroup; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "to_ship", label: "To ship" },
  { value: "Placed", label: "Placed" },
  { value: "Processing", label: "Processing" },
  { value: "Shipped", label: "Shipped" },
  { value: "Delivered", label: "Delivered" },
  { value: "pending", label: "Waiting for payment" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

const cancelled = (order: ShopOrder) => order.paymentStatus === "cancelled";
const waiting = (order: ShopOrder) => order.paymentStatus === "pending";

/** Whether an order is in a group. "To ship": bought (paid, or cash on delivery) and not on its way yet. */
export function inGroup(order: ShopOrder, group: OrderGroup): boolean {
  switch (group) {
    case "all": return true;
    case "cancelled": return cancelled(order);
    case "pending": return waiting(order);
    case "open": return order.status !== "Delivered" && !cancelled(order);
    case "to_ship": return (order.status === "Placed" || order.status === "Processing") && !cancelled(order) && !waiting(order)
      && !(order.paymentStatus === "paid" && (order.extraShippingDue ?? 0) > 0)
      && order.items.some((item) => !item.isService);
    default: return order.status === group && !cancelled(order) && !waiting(order);
  }
}

const paymentText = (order: ShopOrder) => order.paymentStatus === "paid" ? `Paid (${order.paymentMethod === "payo" ? "Payo" : "Chapa"})`
  : order.paymentStatus === "pending" ? "Waiting for payment"
  : order.paymentStatus === "cancelled" ? "Cancelled"
  : "Cash on delivery";

export function orderTotal(order: ShopOrder): number {
  return Math.round((order.items.reduce((sum, item) => sum + lineTotal(item.price, item.quantity), 0)
    + (order.shippingFee ?? 0) + (order.serviceCharge ?? 0) + (order.rideFee ?? 0) + (order.keepsakeFee ?? 0) + (order.extraShippingPaid ?? 0) + (order.extraShippingDue ?? 0) + (order.paymentFee ?? 0) - (order.promo?.discount ?? 0) - (order.spendDiscount?.discount ?? 0)) * 100) / 100;
}

const choices = (options?: Record<string, string>) => Object.entries(options || {}).map(([name, value]) => `${name}: ${value}`).join(", ");
const address = (order: ShopOrder) => order.delivery
  ? [order.delivery.addressLine1, order.delivery.addressLine2, order.delivery.city, order.delivery.region].filter(Boolean).join(", ")
  : "";

/** A spreadsheet of the orders: one row per product, the order's details on each row. */
export function ordersCsv(orders: ShopOrder[]): string {
  const cell = (value: unknown) => {
    const text = value === undefined || value === null ? "" : String(value);
    // Quote everything; a leading = + - @ would run as a formula in Excel.
    return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
  };
  const head = ["Order", "Placed", "Status", "Payment", "Customer", "Customer phone or email", "Recipient", "Recipient phone",
    "City", "Address", "Map", "Product", "Choices", "In the package", "Quantity", "Price (ETB)", "Line total (ETB)", "Delivery (ETB)", "Order total (ETB)", "Tracking"];
  const rows = orders.flatMap((order) => order.items.map((item, index) => [
    order.orderNumber, new Date(order.placedAt).toLocaleString(), order.status, paymentText(order),
    order.customer.name, order.customer.phone || order.customer.email || "",
    order.delivery?.recipientName || "", order.delivery?.phone || "", order.delivery?.city || "", address(order),
    typeof order.delivery?.latitude === "number" ? `https://www.google.com/maps/search/?api=1&query=${order.delivery.latitude},${order.delivery.longitude}` : "",
    item.name, choices(item.options),
    item.contents?.map((content) => `${formatQuantity(content.quantity, content.unit)} ${content.name}`).join("; ") || "",
    formatQuantity(item.quantity, item.unit), item.price, lineTotal(item.price, item.quantity),
    index === 0 ? order.shippingFee ?? "" : "", index === 0 ? orderTotal(order) : "", order.trackingNumber || "",
  ]));
  // The BOM lets Excel read Amharic names correctly.
  return "\uFEFF" + [head, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

export function downloadCsv(orders: ShopOrder[], name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([ordersCsv(orders)], { type: "text/csv;charset=utf-8" }));
  link.download = `${name}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export type PackingLine = { name: string; choices: string; unit: ShopOrder["items"][number]["unit"]; quantity: number; image: string; orders: number };

/** How much of each product (and choice) the orders need, most first. Packages count their contents. */
export function packingList(orders: ShopOrder[]): PackingLine[] {
  const lines = new Map<string, PackingLine>();
  const add = (name: string, options: string, unit: PackingLine["unit"], quantity: number, image: string, orderId: string, seen: Set<string>) => {
    const key = `${name}|${options}|${unit ?? ""}`;
    const line = lines.get(key) ?? { name, choices: options, unit, quantity: 0, image, orders: 0 };
    line.quantity = Math.round((line.quantity + quantity) * 1000) / 1000;
    if (!seen.has(key + orderId)) { line.orders += 1; seen.add(key + orderId); }
    lines.set(key, line);
  };
  const seen = new Set<string>();
  for (const order of orders) {
    for (const item of order.items) {
      if (item.isService) continue;
      if (item.contents?.length) item.contents.forEach((content) => add(content.name, "", content.unit, content.quantity * item.quantity, item.image, order.id, seen));
      else add(item.name, choices(item.options), item.unit, item.quantity, item.image, order.id, seen);
    }
  }
  return [...lines.values()].sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name));
}

const html = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const isPicture = (src: string) => Boolean(src) && !/\.(mp4|webm|mov)(\?|$)/i.test(src);

/** Prints the orders (or saves them as a PDF from the print window): the packing list, then each order. */
export function printOrders(orders: ShopOrder[], title: string, money: (amount: number) => string) {
  const packing = packingList(orders);
  const body = `
    <header><h1>Mesob · ${html(title)}</h1><p>${orders.length} order${orders.length === 1 ? "" : "s"} · printed ${html(new Date().toLocaleString())}</p></header>
    ${packing.length ? `<h2>To prepare</h2>
    <table class="packing"><thead><tr><th></th><th>Product</th><th>Choices</th><th>Quantity</th><th>Orders</th><th>✓</th></tr></thead><tbody>
      ${packing.map((line) => `<tr><td>${isPicture(line.image) ? `<img src="${html(line.image)}" alt="">` : ""}</td><td>${html(line.name)}</td><td>${html(line.choices)}</td>
        <td><b>${html(formatQuantity(line.quantity, line.unit))}</b></td><td>${line.orders}</td><td class="tick"></td></tr>`).join("")}
    </tbody></table>` : ""}
    <h2>Orders</h2>
    ${orders.map((order) => `<section class="order">
      <div class="order-head"><b>${html(order.orderNumber)}</b><span>${html(new Date(order.placedAt).toLocaleString())}</span><span>${html(order.status)} · ${html(paymentText(order))}</span></div>
      <div class="order-body">
        <div><small>Deliver to</small><b>${html(order.service?.businessName ?? order.delivery?.recipientName ?? "")}</b><span>${html(order.service?.businessPhone || order.delivery?.phone || "")}</span><span>${html(address(order))}</span></div>
        <div><small>Ordered by</small><b>${html(order.customer.name)}</b><span>${html(order.customer.phone || order.customer.email || "")}</span></div>
      </div>
      <table class="items"><tbody>
        ${order.items.map((item) => `<tr><td>${isPicture(item.image) ? `<img src="${html(item.image)}" alt="">` : ""}</td><td>${html(item.name)}${item.options ? `<small>${html(choices(item.options))}</small>` : ""}${item.contents ? `<small>${html(item.contents.map((content) => `${formatQuantity(content.quantity, content.unit)} ${content.name}`).join(" · "))}</small>` : ""}</td>
          <td>× ${html(formatQuantity(item.quantity, item.unit))}</td><td class="num">${html(money(lineTotal(item.price, item.quantity)))}</td></tr>`).join("")}
        <tr class="total"><td></td><td>Total${order.shippingFee !== undefined ? " (with delivery)" : ""}</td><td></td><td class="num">${html(money(orderTotal(order)))}</td></tr>
      </tbody></table>
    </section>`).join("")}`;
  const style = `
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font: 11px/1.35 system-ui, "Segoe UI", "Noto Sans Ethiopic", "Nyala", sans-serif; color: #1d241e; }
    header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #1d241e; margin-bottom: 8px; }
    h1 { font-size: 18px; margin: 0 0 4px; } h2 { font-size: 14px; margin: 14px 0 6px; } header p { margin: 0; color: #555; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid #ddd; vertical-align: middle; }
    th { font-size: 10px; text-transform: uppercase; color: #555; }
    img { width: 34px; height: 34px; object-fit: cover; border-radius: 4px; display: block; }
    td:first-child { width: 46px; }
    .tick { width: 26px; } .tick::after { content: ""; display: block; width: 14px; height: 14px; border: 1.5px solid #333; border-radius: 3px; }
    .order { border: 1px solid #bbb; border-radius: 6px; padding: 8px; margin-bottom: 8px; break-inside: avoid; }
    .order-head { display: flex; gap: 12px; flex-wrap: wrap; align-items: baseline; margin-bottom: 6px; } .order-head b { font-size: 13px; } .order-head span { color: #555; }
    .order-body { display: grid; grid-template-columns: 1.4fr 1fr; gap: 10px; margin-bottom: 6px; }
    .order-body div { display: grid; } .order-body small { text-transform: uppercase; color: #777; font-size: 9px; }
    .items small { display: block; color: #666; } .num { text-align: right; white-space: nowrap; } .total td { font-weight: 700; border-bottom: 0; }`;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.append(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Mesob · ${html(title)}</title><style>${style}</style></head><body>${body}</body></html>`);
  doc.close();
  // Print once the pictures are in (or after a few seconds, whichever comes first).
  const images = [...doc.images];
  let printed = false;
  const print = () => {
    if (printed) return;
    printed = true;
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  Promise.all(images.map((image) => (image.complete ? Promise.resolve() : new Promise((done) => { image.onload = image.onerror = done; })))).then(print);
  window.setTimeout(print, 4000);
}
