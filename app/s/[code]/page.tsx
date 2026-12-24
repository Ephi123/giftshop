import type { Metadata } from "next";
import { PreferenceToggles } from "../../components/Preferences";
import { RateService } from "../../components/ServiceRating";
import { formatGiftCode, normalizeGiftCode } from "../../lib/giftCode";
import { getLang } from "../../lib/i18n/server";
import { translator } from "../../lib/i18n";
import { bookingTime, mapsLink } from "../../lib/services";
import { ensureSchema, getDb } from "../../lib/server/db";
import RidePickup from "./RidePickup";

// /s/<service code>: the link in the recipient's SMS. Shows what was booked for them,
// when, where, and the code to show there. Once it's done, the link in their second SMS
// (with ?rate=) lets them rate it. It doesn't give away the flower or message.

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = translator(await getLang());
  return { title: t("Your service · Mesob"), robots: { index: false } };
}

type Booking = {
  rating_token: string | null; stars: number | null; review: string | null;
  service_name: string; business_name: string; business_phone: string; includes: string[]; starts_at: Date; status: string; for_self: boolean;
  sender: string; recipient_name: string; address_line_1: string; city: string; region: string; latitude: number | null; longitude: number | null;
};

export default async function ServiceCodePage({ params, searchParams }: {
  params: Promise<{ code: string }>; searchParams: Promise<{ rate?: string | string[] }>;
}) {
  const lang = await getLang();
  const t = translator(lang);
  const raw = (await params).code;
  const code = normalizeGiftCode(raw.slice(0, 20));
  let booking: Booking | undefined;
  if (code) {
    await ensureSchema();
    const result = await getDb().query<Booking>(
      `SELECT bookings.service_name, bookings.business_name, bookings.business_phone, bookings.includes, bookings.starts_at, bookings.status, bookings.for_self,
              bookings.rating_token, bookings.stars, bookings.review,
              senders.display_name AS sender, deliveries.recipient_name, deliveries.address_line_1, deliveries.city, deliveries.region,
              deliveries.latitude, deliveries.longitude
         FROM service_bookings bookings
         JOIN orders ON orders.id = bookings.order_id
         JOIN app_users senders ON senders.id = orders.customer_id
         JOIN order_deliveries deliveries ON deliveries.order_id = orders.id
        WHERE bookings.service_code = $1 AND orders.payment_status IN ('paid', 'unpaid')`,
      [code],
    );
    booking = result.rows[0];
  }
  const token = (await searchParams).rate;
  const mayRate = Boolean(booking?.rating_token) && booking?.rating_token === token;
  const first = (name: string) => name.trim().split(/\s+/)[0] || "";

  return (
    <main className="recipient-page">
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/"><span className="brand-en">Mesob</span><span className="brand-am" lang="am">መሶብ</span></a>
        <PreferenceToggles />
      </header>
      <section className="recipient-card service-ticket">
        {!booking || !code ? (
          <>
            <span className="recipient-emoji" aria-hidden="true">🔍</span>
            <h1>{t("We couldn't find this service")}</h1>
            <p>{t("Open the link in your SMS again, or ask the person who sent it.")}</p>
          </>
        ) : (
          <>
            <span className="recipient-emoji" aria-hidden="true">{booking.status === "done" ? "💐" : "🎀"}</span>
            <h1>{booking.status === "done"
              ? t("We hope you enjoyed it, {name}!", { name: first(booking.recipient_name) })
              : booking.for_self
                ? t("{name}, your service is booked", { name: first(booking.recipient_name) })
                : t("{name}, {sender} booked something for you", { name: first(booking.recipient_name), sender: first(booking.sender) })}</h1>
            <h2>{booking.service_name}</h2>
            {booking.status === "done" && (mayRate
              ? <RateService code={code} token={booking.rating_token!} stars={booking.stars} text={booking.review || ""} />
              : booking.stars === null && <p>{t("To rate it, open the link in our newest SMS to you.")}</p>)}
            {booking.includes.length > 0 && <p>{booking.includes.join(" · ")}</p>}
            <dl className="service-facts">
              <div><dt>{t("When?")}</dt><dd>{bookingTime(booking.starts_at, lang)}</dd></div>
              <div><dt>{t("Where")}</dt><dd>{booking.business_name}<br />{booking.address_line_1}, {booking.region}, {booking.city}</dd></div>
              {booking.business_phone && <div><dt>{t("Phone")}</dt><dd><a href={`tel:${booking.business_phone}`}>{booking.business_phone}</a></dd></div>}
            </dl>
            {booking.latitude !== null && booking.longitude !== null && (
              <a className="button button-outline" href={mapsLink({ latitude: booking.latitude, longitude: booking.longitude })} target="_blank" rel="noreferrer">📍 {t("Open the map")}</a>
            )}
            {booking.status !== "done" && <RidePickup code={code} />}
            {booking.status !== "done" && (
              <div className="service-code"><small>{t("Your service code")}</small><b>{formatGiftCode(code)}</b><span>{t("Show it when you get there. Need another day? Call them.")}</span></div>
            )}
          </>
        )}
      </section>
      <footer className="recipient-footer"><a href="/">Mesob · መሶብ</a></footer>
    </main>
  );
}
