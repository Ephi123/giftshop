"use client";

import { useState } from "react";
import LocationPicker, { type MapPoint } from "../components/LocationPicker";
import { readApiError } from "../components/form";
import type { DeliveryAddress } from "../lib/shop";

// Admin → Orders: change where an order goes (address and map pin). The buyer and driver are told.

export default function AdminLocationEditor({ orderId, delivery, onSaved }: { orderId: string; delivery: DeliveryAddress; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ addressLine1: delivery.addressLine1, addressLine2: delivery.addressLine2, city: delivery.city, region: delivery.region });
  const [pin, setPin] = useState<MapPoint | null>(typeof delivery.latitude === "number" && typeof delivery.longitude === "number" ? { latitude: delivery.latitude, longitude: delivery.longitude } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!open) return <button type="button" className="text-button admin-location-open" onClick={() => setOpen(true)}>✎ Change location</button>;

  const field = (key: keyof typeof form, label: string) => (
    <label className="field-label">{label}
      <input value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
    </label>
  );

  async function save() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/location`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, ...(pin ? pin : {}) }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "The delivery location couldn't be saved. Please try again."));
      setOpen(false);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The delivery location couldn't be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-location-editor">
      <p className="eyebrow">Change the delivery location</p>
      {field("addressLine1", "Street address or landmark")}
      {field("addressLine2", "House or apartment (optional)")}
      <div className="admin-location-row">{field("city", "City")}{field("region", "Area / sub-city")}</div>
      <LocationPicker value={pin} onChange={setPin} />
      <small>The buyer and the delivery person are told. The delivery fee doesn&apos;t change.</small>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="admin-location-actions">
        <button type="button" className="button button-dark" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save location"}</button>
        <button type="button" className="button button-outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
