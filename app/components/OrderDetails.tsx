"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { deliveryMapLink, type OrderItem, type ShopOrder } from "../lib/shop";
import { formatQuantity, lineTotal } from "../lib/units";
import ProductMedia from "./ProductMedia";
import RideSummary from "./RideSummary";
import { rideClassNames } from "../lib/rides";
import { useT } from "./Preferences";

// One order in full, in a window over the page: big pictures of what was ordered (tap one to see it
// larger), who it goes to, and what was paid. Customers open it from their orders, Admin from an order
// card or by scanning the QR on a parcel.

type Props = {
  order: ShopOrder;
  onClose: () => void;
  /** Shows an amount in birr the way this page shows money. */
  money: (amountEtb: number) => string;
  /** Admin: show the customer who placed it. */
  showCustomer?: boolean;
  /** Extra buttons at the bottom, e.g. Admin's "Go to this order". */
  actions?: ReactNode;
};

export default function OrderDetails({ order, onClose, money, showCustomer, actions }: Props) {
  const t = useT();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState<OrderItem | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (zoomRef.current) setZoom(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const itemsTotal = order.items.reduce((sum, item) => sum + lineTotal(item.price, item.quantity), 0);
  const total = Math.round((itemsTotal + (order.shippingFee ?? 0) + (order.serviceCharge ?? 0) + (order.rideFee ?? 0) + (order.keepsakeFee ?? 0) + (order.extraShippingPaid ?? 0) + (order.extraShippingDue ?? 0) + (order.paymentFee ?? 0) - (order.promo?.discount ?? 0) - (order.spendDiscount?.discount ?? 0)) * 100) / 100;
  const delivery = order.delivery;
  const map = delivery ? deliveryMapLink(delivery) : null;
  const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const payment = order.paymentStatus === "paid" ? t("Paid")
    : order.paymentStatus === "pending" ? t("Waiting for payment")
    : order.paymentStatus === "cancelled" ? t("Cancelled: never paid")
    : order.paymentStatus === "unpaid" ? t("Pay on delivery") : "";

  return (
    <div className="order-details-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="order-details" role="dialog" aria-modal="true" aria-labelledby={`order-details-${order.id}`}>
        <header className="order-details-head">
          <div>
            <p className="eyebrow">{t("Order")}</p>
            <h2 id={`order-details-${order.id}`}>{order.orderNumber}</h2>
            <span>{when(order.placedAt)}{order.trackingNumber ? ` · ${t("Tracking")} ${order.trackingNumber}` : ""}</span>
          </div>
          <span className={`status-pill status-${order.status.toLowerCase()}`}>{t(order.status)}</span>
          <button ref={closeRef} type="button" className="order-details-close" onClick={onClose} aria-label={t("Close")}>×</button>
        </header>

        <ul className="order-details-items">
          {order.items.map((item, index) => (
            <li key={`${item.id}-${index}`}>
              <button type="button" className="order-details-picture" onClick={() => setZoom(item)} aria-label={t("See {name} larger", { name: t(item.name) })}>
                <ProductMedia src={item.image} alt="" />
                <span aria-hidden="true">⤢</span>
              </button>
              <div>
                <b>{item.isService ? "🎀 " : item.contents ? "🧺 " : ""}{t(item.name)}</b>
                <small>× {formatQuantity(item.quantity, item.unit)} · {money(item.price)}</small>
                {item.options && Object.entries(item.options).map(([name, value]) => <small className="order-option" key={name}>{t(name)}: {t(value)}</small>)}
                {item.contents && <small className="order-option">{item.contents.map((content) => `${formatQuantity(content.quantity, content.unit)} ${t(content.name)}`).join(" · ")}</small>}
              </div>
              <b className="order-details-line">{money(lineTotal(item.price, item.quantity))}</b>
            </li>
          ))}
        </ul>

        <div className="order-details-grid">
          {showCustomer && (
            <div>
              <p className="eyebrow">{t("Ordered by")}</p>
              <b>{order.customer.name}</b>
              <span>{order.customer.email || order.customer.phone}</span>
            </div>
          )}
          {delivery && (
            <div>
              <p className="eyebrow">{order.service ? t("At") : t("Deliver to")}</p>
              <b>{order.service?.businessName ?? delivery.recipientName}</b>
              <span>{order.service?.businessPhone || delivery.phone}</span>
              <address>
                {delivery.addressLine1}{delivery.addressLine2 ? `, ${delivery.addressLine2}` : ""}<br />
                {delivery.city}{delivery.region ? `, ${delivery.region}` : ""}
              </address>
              {map && <a className="map-link" href={map} target="_blank" rel="noreferrer">📍 {t("Pinned location on map")}</a>}
              {delivery.locationConfirmedAt && <span className="route-confirmed-badge">✓ {t("Location confirmed by recipient")}</span>}
            </div>
          )}
          {order.service && (
            <div>
              <p className="eyebrow">🎀 {t("Service")}</p>
              <b>{t(order.service.name)}</b>
              <span>📅 {when(order.service.startsAt)}</span>
            </div>
          )}
          {order.ride && <RideSummary ride={order.ride} recipient={order.delivery?.recipientName.split(" ")[0]} />}
          {order.gift && (
            <div>
              <p className="eyebrow">🎁 {t("Gift message")}</p>
              <b>{t("For {name}", { name: order.gift.recipient })}</b>
              <span>{order.gift.mediaType === "video" ? t("Video message") : order.gift.mediaType === "audio" ? t("Voice message") : t("Written message")}</span>
              <span>{order.giftOpenedAt ? t("Opened {date}", { date: when(order.giftOpenedAt) }) : t("Not opened yet")}</span>
            </div>
          )}
        </div>

        <div className="order-details-money">
          {order.sale && <div><span>{t("{name} sale", { name: order.sale.name })}</span><b>{t("{percent}% off, included", { percent: order.sale.percent })}</b></div>}
          {order.serviceCharge !== undefined && <div><span>{t("Mesob service charge")}</span><b>{money(order.serviceCharge)}</b></div>}
          {order.paymentFee !== undefined && <div><span>{t("Transaction fee")}</span><b>{money(order.paymentFee)}</b></div>}
          {order.promo && <div><span>{t("Promo code {code}", { code: order.promo.code })}</span><b>−{money(order.promo.discount)}</b></div>}
          {order.spendDiscount && <div><span>{t("Spend discount · {percent}% off", { percent: order.spendDiscount.percent })}</span><b>−{money(order.spendDiscount.discount)}</b></div>}
          {order.rideFee !== undefined && order.ride && <div><span>{t("{class} ride", { class: t(rideClassNames[order.ride.class]) })}{order.ride.roundTrip ? ` · ${t("there and back")}` : ""}</span><b>{money(order.rideFee)}</b></div>}
          {order.keepsakeFee !== undefined && <div><span>{t("QR keepsake in epoxy")}</span><b>{money(order.keepsakeFee)}</b></div>}
          {order.extraShippingPaid !== undefined && <div><span>{t("Extra shipping (new location)")}</span><b>{money(order.extraShippingPaid)}</b></div>}
          {order.extraShippingDue !== undefined && <div><span>{t("Extra shipping still owed")}</span><b>{money(order.extraShippingDue)}</b></div>}
          {order.shippingFee !== undefined && <div><span>{t("Delivery")}{order.shippingKm !== undefined ? ` · ${order.shippingKm} km` : ""}</span><b>{money(order.shippingFee)}</b></div>}
          <div className="order-details-total"><span>{t("Total")}</span><b>{money(total)}</b></div>
          {payment && <p className={`admin-payment payment-${order.paymentStatus}`}>{payment}{order.paidAt ? ` · ${when(order.paidAt)}` : ""}</p>}
        </div>

        {actions && <div className="order-details-actions">{actions}</div>}
      </section>

      {zoom && (
        <div className="image-zoom-backdrop" role="dialog" aria-modal="true" aria-label={t(zoom.name)} onClick={() => setZoom(null)}>
          <div className="image-zoom-viewer" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="image-zoom-close" onClick={() => setZoom(null)} aria-label={t("Close")}>×</button>
            <ProductMedia src={zoom.image} alt={t(zoom.name)} video="controls" />
            <p>{t(zoom.name)}{zoom.options ? ` · ${Object.values(zoom.options).map((value) => t(value)).join(" · ")}` : ""}</p>
          </div>
        </div>
      )}
    </div>
  );
}
