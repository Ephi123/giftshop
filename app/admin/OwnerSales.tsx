"use client";

import { useCallback, useEffect, useState } from "react";
import { ChartCard, RankedBars } from "../components/VizCharts";
import { readApiError } from "../components/form";
import { formatPrice } from "../lib/shop";
import type { OwnerSales as Data, OwnerSalesKind, OwnerSalesRange } from "../lib/ownerSales";

// Admin → Sales → Owners' sales: every sale by shop owners and service owners, the owner's and
// Mesob's part of each, and what each owner's balance is right now. One series per chart.

const rangeLabels: Record<OwnerSalesRange, string> = { "7": "Last 7 days", "30": "Last 30 days", "90": "Last 90 days", "365": "Last 12 months", all: "All time" };
const kindLabels: Record<OwnerSalesKind, string> = { all: "Shops and services", shop: "Shops", service: "Services" };
const stateLabels: Record<string, string> = { placed: "Placed", processing: "Being prepared", shipped: "On the way", delivered: "Delivered", booked: "Booked", done: "Done" };
const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const qty = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(2);

export default function OwnerSales() {
  const [range, setRange] = useState<OwnerSalesRange>("30");
  const [kind, setKind] = useState<OwnerSalesKind>("all");
  const [owner, setOwner] = useState<{ id: string; kind: string; name: string } | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (nextRange: OwnerSalesRange, nextKind: OwnerSalesKind) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/owner-sales?range=${nextRange}&kind=${nextKind}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "Owners' sales could not be loaded."));
      setData(await response.json() as Data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Owners' sales could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(range, kind); }, [range, kind, load]);

  const shop = data?.totals.shop;
  const service = data?.totals.service;
  const owed = data?.owners.reduce((sum, row) => sum + row.balance, 0) ?? 0;
  const waiting = data?.owners.reduce((sum, row) => sum + row.waiting, 0) ?? 0;
  const sellers = data?.owners.filter((row) => row.sales > 0) ?? [];
  const sales = data ? (owner ? data.sales.filter((sale) => sale.ownerId === owner.id && sale.kind === owner.kind) : data.sales) : [];
  const pick = (row: { id: string; kind: string; name: string }) => setOwner(owner?.id === row.id && owner.kind === row.kind ? null : row);

  return (
    <section className="viz-root admin-sales owner-sales" aria-label="Owners' sales">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Owners&apos; sales</p>
          <h2>Every sale by shops and services</h2>
          <p>What customers paid, what each owner gets and what Mesob keeps. Balances are as of now, whatever the range.</p>
        </div>
        <div className="owner-sales-controls">
          <div className="viz-ranges" role="group" aria-label="Shops or services">
            {(Object.keys(kindLabels) as OwnerSalesKind[]).map((option) => (
              <button type="button" key={option} className={kind === option ? "selected" : ""} aria-pressed={kind === option} onClick={() => { setOwner(null); setKind(option); }}>
                {kind === option && <span aria-hidden="true">✓ </span>}{kindLabels[option]}
              </button>
            ))}
          </div>
          <div className="viz-ranges" role="group" aria-label="Time range">
            {(Object.keys(rangeLabels) as OwnerSalesRange[]).map((option) => (
              <button type="button" key={option} className={range === option ? "selected" : ""} aria-pressed={range === option} onClick={() => setRange(option)}>
                {range === option && <span aria-hidden="true">✓ </span>}{rangeLabels[option]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {!data && loading && <p className="word-card-empty">Loading owners&apos; sales…</p>}

      {data && shop && service && (
        <div className={`viz-body${loading ? " viz-loading" : ""}`} aria-busy={loading}>
          <div className="viz-tiles">
            {kind !== "service" && <div className="viz-tile"><span>Shop sales</span><b>{formatPrice(shop.customerPaid)}</b><small>{shop.sales} {shop.sales === 1 ? "sale" : "sales"} · owners {formatPrice(shop.ownerGets)}</small></div>}
            {kind !== "shop" && <div className="viz-tile"><span>Service bookings</span><b>{formatPrice(service.customerPaid)}</b><small>{service.sales} {service.sales === 1 ? "booking" : "bookings"} · owners {formatPrice(service.ownerGets)}</small></div>}
            <div className="viz-tile"><span>Mesob kept</span><b>{formatPrice(shop.mesbo + service.mesbo)}</b><small>{rangeLabels[data.range].toLowerCase()}</small></div>
            <div className="viz-tile"><span>Owed to owners now</span><b>{formatPrice(owed)}</b><small>{waiting > 0 ? `${formatPrice(waiting)} asked for, to send` : "nothing asked for"}</small></div>
          </div>

          <ChartCard
            title="Who sells most"
            subtitle={`What customers paid · ${rangeLabels[data.range].toLowerCase()}`}
            table={(
              <table className="viz-table">
                <thead><tr><th>Owner</th><th>Sales</th><th>Customers paid</th><th>Owner&apos;s part</th><th>Mesob&apos;s part</th></tr></thead>
                <tbody>{sellers.map((row) => (
                  <tr key={`${row.kind}-${row.id}`}><td>{row.name}</td><td>{row.sales}</td><td>{formatPrice(row.customerPaid)}</td><td>{formatPrice(row.ownerGets)}</td><td>{formatPrice(row.mesbo)}</td></tr>
                ))}</tbody>
              </table>
            )}
          >
            {sellers.length === 0 ? <p className="viz-empty">No sales in this period yet.</p> : (
              <RankedBars
                ariaLabel="What customers paid, by owner"
                rows={sellers.slice(0, 10).map((row) => ({
                  key: `${row.kind}-${row.id}`,
                  label: row.name,
                  sublabel: row.kind === "shop" ? "Shop" : "Service",
                  value: row.customerPaid,
                  note: formatPrice(row.customerPaid),
                  tooltip: (
                    <>
                      <b>{row.name}</b>
                      <span><i>{row.kind === "shop" ? "Products sold" : "Bookings"}</i> {row.sales}</span>
                      <span><i>Customers paid</i> {formatPrice(row.customerPaid)}</span>
                      <span><i>Owner&apos;s part</i> {formatPrice(row.ownerGets)}</span>
                      <span><i>Mesob&apos;s part</i> {formatPrice(row.mesbo)}</span>
                    </>
                  ),
                }))}
              />
            )}
          </ChartCard>

          <section className="viz-card">
            <header className="viz-card-head"><div><h3>Owners and their money</h3><p>Choose an owner to see only their sales below.</p></div></header>
            <div className="viz-table-wrap owner-sales-table">
              <table className="viz-table">
                <thead><tr><th>Owner</th><th>Sales</th><th>Customers paid</th><th>Owner&apos;s part</th><th>Mesob&apos;s part</th><th>Balance now</th><th>Asked for</th><th>Sent in all</th><th>Not theirs yet</th></tr></thead>
                <tbody>{data.owners.map((row) => {
                  const selected = owner?.id === row.id && owner.kind === row.kind;
                  return (
                    <tr key={`${row.kind}-${row.id}`} className={selected ? "selected" : ""}>
                      <td>
                        <button type="button" className="text-button" aria-pressed={selected} onClick={() => pick(row)}>{selected ? "✓ " : ""}{row.name}</button>
                        <small className="owner-sales-kind">{row.kind === "shop" ? "Shop" : "Service"}{row.active ? "" : " · turned off"}</small>
                      </td>
                      <td>{row.sales}</td><td>{formatPrice(row.customerPaid)}</td><td>{formatPrice(row.ownerGets)}</td><td>{formatPrice(row.mesbo)}</td>
                      <td><b>{formatPrice(row.balance)}</b></td><td>{row.waiting ? formatPrice(row.waiting) : "—"}</td><td>{formatPrice(row.sent)}</td><td>{formatPrice(row.onTheWay)}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
              {data.owners.length === 0 && <p className="viz-empty">No owners yet.</p>}
            </div>
          </section>

          <section className="viz-card">
            <header className="viz-card-head">
              <div>
                <h3>{owner ? `Sales of ${owner.name}` : "Every sale"}</h3>
                <p>{rangeLabels[data.range]} · newest first{data.more && !owner ? " · the latest 300" : ""}</p>
              </div>
              {owner && <button type="button" className="viz-table-toggle" onClick={() => setOwner(null)}>Show every owner</button>}
            </header>
            {sales.length === 0 ? <p className="viz-empty">No sales in this period yet.</p> : (
              <div className="viz-table-wrap owner-sales-table">
                <table className="viz-table">
                  <thead><tr><th>When</th><th>Order</th><th>Owner</th><th>What</th><th>Customer paid</th><th>Owner gets</th><th>Mesob</th><th>State</th></tr></thead>
                  <tbody>{sales.map((sale) => (
                    <tr key={`${sale.kind}-${sale.id}`}>
                      <td>{when(sale.at)}</td><td>{sale.orderNumber}</td><td>{sale.ownerName || "Removed owner"}</td>
                      <td>{sale.item}{sale.kind === "shop" && sale.quantity !== 1 ? ` × ${qty(sale.quantity)}` : ""}</td>
                      <td>{formatPrice(sale.customerPaid)}</td><td>{formatPrice(sale.ownerGets)}</td><td>{formatPrice(sale.mesbo)}</td>
                      <td>{stateLabels[sale.state] || sale.state}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
