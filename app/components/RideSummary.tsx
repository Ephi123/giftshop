"use client";

import { rideClassNames, rideStatusText, type OrderRide } from "../lib/rides";
import { useT } from "./Preferences";

// A ride to a booked service, as an order shows it: class, where it stands, the pickup and the driver.
export default function RideSummary({ ride, recipient, children }: { ride: OrderRide; recipient?: string; children?: React.ReactNode }) {
  const t = useT();
  const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className={`ride-summary ride-${ride.status}`}>
      <p className="eyebrow">🚗 {t("{class} ride", { class: t(rideClassNames[ride.class]) })}{ride.roundTrip ? ` · ${t("there and back")}` : ""}</p>
      <b>{t(rideStatusText[ride.status])}</b>
      {ride.pickup
        ? <span>{t("Pickup {time}", { time: when(ride.pickup.at) })} · {ride.pickup.address} · {t("{km} km", { km: ride.pickup.km })}</span>
        : ride.status === "waiting" && <span>{t("Waiting for {name} to pin where to be picked up.", { name: recipient || t("the recipient") })}</span>}
      {ride.driver
        ? <span>{t("Driver")}: {ride.driver.name}{ride.driver.car ? ` · ${ride.driver.car}` : ""}{ride.driver.phone ? <> · <a href={`tel:${ride.driver.phone}`}>{ride.driver.phone}</a></> : null}</span>
        : ride.status === "waiting" && <span>{t("A driver will be assigned before the pickup.")}</span>}
      {children}
    </div>
  );
}
