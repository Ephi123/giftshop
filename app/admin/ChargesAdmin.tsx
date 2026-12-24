"use client";

import PaymentFeeAdmin from "./PaymentFeeAdmin";
import ShippingAdmin from "./ShippingAdmin";
import MarkupsAdmin from "./MarkupsAdmin";
import { RideFaresAdmin } from "./RideSettingsAdmin";
import KeepsakeAdmin from "./KeepsakeAdmin";
import ReferralAdmin from "./ReferralAdmin";
import SpendDiscountAdmin from "./SpendDiscountAdmin";

// Admin → Charges & shipping: everything Mesob adds to what customers see, in one place.
// Owners' products and services carry Mesob's percent; checkout adds shipping, the QR keepsake and rides.

export default function ChargesAdmin() {
  return (
    <div className="charges-admin">
      <section className="admin-users-heading">
        <div>
          <p className="eyebrow">What customers pay on top</p>
          <h2>Charges &amp; shipping</h2>
          <p>Owners&apos; products and services show their price with Mesob&apos;s percent on top. At checkout come shipping by distance, the QR keepsake for a gift with a message, and a ride if one is booked.</p>
        </div>
      </section>
      <MarkupsAdmin />
      <KeepsakeAdmin />
      <SpendDiscountAdmin />
      <ReferralAdmin />
      <ShippingAdmin />
      <RideFaresAdmin />
      <PaymentFeeAdmin />
    </div>
  );
}
