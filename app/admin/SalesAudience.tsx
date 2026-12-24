"use client";

import { useState } from "react";
import { ChartCard, RankedBars, barPath, niceTicks, useWidth } from "../components/VizCharts";
import type { AudienceRow, SalesAudience } from "../lib/analytics";
import { sexNames, type Sex } from "../lib/customerAbout";

// Admin → Sales, second half: who buys, where, what and when. Every chart is one series (one
// colour, no legend), with a table view. Ranked by sales in birr.

const birr = (value: number) => `${Math.round(value).toLocaleString()} ETB`;
const count = (value: number) => value.toLocaleString();
const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const countryName = (code: string) => {
  if (!code) return "Not known";
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; }
};

function Table({ rows, label, first }: { rows: AudienceRow[]; label: (row: AudienceRow) => string; first: string }) {
  const total = rows.reduce((sum, row) => sum + row.revenue, 0);
  return (
    <table className="viz-table">
      <thead><tr><th>{first}</th><th>Sales</th><th>Share</th><th>Orders</th><th>Buyers</th><th>Products sold</th></tr></thead>
      <tbody>{rows.map((row) => (
        <tr key={row.key}><td>{label(row)}</td><td>{birr(row.revenue)}</td><td>{total ? `${Math.round((row.revenue / total) * 100)}%` : "—"}</td><td>{count(row.orders)}</td><td>{count(row.buyers)}</td><td>{count(row.items)}</td></tr>
      ))}</tbody>
    </table>
  );
}

/** Ranked bars by sales, with share, orders and buyers in the tooltip. */
function Ranked({ rows, label, ariaLabel, sublabel }: { rows: AudienceRow[]; label: (row: AudienceRow) => string; ariaLabel: string; sublabel?: (row: AudienceRow) => string }) {
  const total = rows.reduce((sum, row) => sum + row.revenue, 0);
  const shown = rows.filter((row) => row.orders > 0);
  if (!shown.length) return <p className="viz-empty">No sales in this period yet.</p>;
  return (
    <RankedBars ariaLabel={ariaLabel} rows={shown.map((row) => ({
      key: row.key,
      label: label(row),
      ...(sublabel ? { sublabel: sublabel(row) } : {}),
      value: row.revenue,
      note: `${birr(row.revenue)} · ${total ? Math.round((row.revenue / total) * 100) : 0}%`,
      tooltip: (
        <>
          <b>{label(row)}</b>
          <span><i>Sales</i> {birr(row.revenue)}</span>
          <span><i>Orders</i> {count(row.orders)}</span>
          <span><i>Buyers</i> {count(row.buyers)}</span>
          <span><i>Products sold</i> {count(row.items)}</span>
        </>
      ),
    }))} />
  );
}

/** Columns in a fixed order (weekdays, hours): orders per column, one colour. */
function Columns({ rows, label, short, ariaLabel }: { rows: AudienceRow[]; label: (row: AudienceRow) => string; short: (row: AudienceRow, index: number) => string; ariaLabel: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 220;
  const margin = { top: 12, right: 8, bottom: 26, left: 34 };
  const plotWidth = Math.max(0, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const ticks = niceTicks(Math.max(...rows.map((row) => row.orders), 0));
  const top = ticks[ticks.length - 1] || 1;
  const band = rows.length ? plotWidth / rows.length : 0;
  const barWidth = Math.max(1, Math.min(28, band - 2));
  const y = (value: number) => margin.top + plotHeight - (value / top) * plotHeight;
  const labelEvery = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(plotWidth / 34))));
  const hovered = hover !== null ? rows[hover] : null;
  return (
    <div className="viz-plot" ref={box} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line className={tick === 0 ? "viz-baseline" : "viz-grid"} x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} />
              <text className="viz-tick" x={margin.left - 7} y={y(tick)} dy="0.32em" textAnchor="end">{count(tick)}</text>
            </g>
          ))}
          {rows.map((row, index) => {
            const x = margin.left + index * band + (band - barWidth) / 2;
            return (
              <g key={row.key}>
                {row.orders > 0 && <path className={`viz-bar${hover === index ? " active" : ""}`} d={barPath(x, y(row.orders), barWidth, y(0) - y(row.orders))} />}
                {index % labelEvery === 0 && <text className="viz-tick" x={margin.left + index * band + band / 2} y={height - 8} textAnchor="middle">{short(row, index)}</text>}
                <rect x={margin.left + index * band} y={margin.top} width={band} height={plotHeight} fill="transparent" onMouseEnter={() => setHover(index)} />
              </g>
            );
          })}
        </svg>
      )}
      {hovered && hover !== null && (
        <div className="viz-tooltip" style={{ left: Math.min(Math.max(margin.left + hover * band + band / 2, 80), Math.max(80, width - 80)), top: 4 }}>
          <b>{label(hovered)}</b>
          <span><i>Orders</i> {count(hovered.orders)}</span>
          <span><i>Sales</i> {birr(hovered.revenue)}</span>
          <span><i>Buyers</i> {count(hovered.buyers)}</span>
        </div>
      )}
    </div>
  );
}

const sexLabel = (key: string) => (key === "unknown" ? "Didn't say" : sexNames[key as Sex] === "Woman" ? "Women" : "Men");
const ageLabel = (key: string) => (key === "unknown" ? "Didn't say" : key);
const groupLabel = (group: string) => (group === "female" ? "Women" : group === "male" ? "Men" : `Age ${group}`);

export default function SalesAudienceView({ data, period }: { data: SalesAudience; period: string }) {
  const c = data.customers;
  const hourLabel = (row: AudienceRow) => `${row.key.padStart(2, "0")}:00–${String((Number(row.key) + 1) % 24).padStart(2, "0")}:00`;
  return (
    <>
      <section className="viz-card sales-insights" aria-label="What the figures suggest">
        <h3>💡 What the figures suggest</h3>
        <ul>{data.insights.map((line) => <li key={line}>{line}</li>)}</ul>
      </section>

      <div className="viz-tiles">
        <div className="viz-tile"><span>Buyers</span><b>{count(c.buyers)}</b><small>{period.toLowerCase()}</small></div>
        <div className="viz-tile"><span>New buyers</span><b>{count(c.newBuyers)}</b><small>first order in this period</small></div>
        <div className="viz-tile"><span>Came back</span><b>{count(c.returning)}</b><small>had bought before</small></div>
        <div className="viz-tile"><span>Ordered again</span><b>{c.repeatShare}%</b><small>of all customers, all time</small></div>
        <div className="viz-tile"><span>From abroad</span><b>{count(c.abroad)}</b><small>buyers outside Ethiopia</small></div>
        <div className="viz-tile"><span>Never bought</span><b>{count(c.neverBought)}</b><small>signed up, no order yet</small></div>
      </div>

      <h3 className="sales-section">Where</h3>
      <div className="viz-grid-2">
        <ChartCard title="Where gifts go" subtitle={`${period} · the delivery city, by sales`} table={<Table rows={data.cities} label={(row) => row.key} first="City" />}>
          <Ranked rows={data.cities} label={(row) => row.key} ariaLabel="Sales by delivery city" />
        </ChartCard>
        <ChartCard title="Where buyers are" subtitle={`${period} · the country they ordered from`} table={<Table rows={data.countries} label={(row) => countryName(row.key)} first="Country" />}>
          <Ranked rows={data.countries} label={(row) => countryName(row.key)} ariaLabel="Sales by the buyer's country" />
        </ChartCard>
      </div>

      <h3 className="sales-section">What</h3>
      <ChartCard title="Best sellers" subtitle={`${period} · top ${data.products.length} by sales`} table={<Table rows={data.products} label={(row) => row.key} first="Product" />}>
        <Ranked rows={data.products} label={(row) => row.key} sublabel={(row) => (data.products.find((product) => product.key === row.key)?.category ?? "")} ariaLabel="Best-selling products by sales" />
      </ChartCard>

      <h3 className="sales-section">When</h3>
      <div className="viz-grid-2">
        <ChartCard title="Orders by day of the week" subtitle={`${period} · Addis Ababa time`} table={<Table rows={data.weekdays} label={(row) => weekdayNames[Number(row.key)]} first="Day" />}>
          {c.buyers ? <Columns rows={data.weekdays} label={(row) => weekdayNames[Number(row.key)]} short={(row) => weekdayNames[Number(row.key)].slice(0, 3)} ariaLabel="Orders by day of the week" /> : <p className="viz-empty">No sales in this period yet.</p>}
        </ChartCard>
        <ChartCard title="Orders by hour" subtitle={`${period} · Addis Ababa time`} table={<Table rows={data.hours.filter((row) => row.orders > 0)} label={hourLabel} first="Hour" />}>
          {c.buyers ? <Columns rows={data.hours} label={hourLabel} short={(row) => row.key.padStart(2, "0")} ariaLabel="Orders by hour of the day" /> : <p className="viz-empty">No sales in this period yet.</p>}
        </ChartCard>
      </div>

      <h3 className="sales-section">Who</h3>
      <div className="viz-grid-2">
        <ChartCard title="Women and men" subtitle={`${period} · from Account → About you`} table={<Table rows={data.sexes} label={(row) => sexLabel(row.key)} first="Buyers" />}>
          <Ranked rows={data.sexes} label={(row) => sexLabel(row.key)} ariaLabel="Sales by the buyer's sex" />
        </ChartCard>
        <ChartCard title="Age groups" subtitle={`${period} · from the birth year customers give`} table={<Table rows={data.ages} label={(row) => ageLabel(row.key)} first="Age" />}>
          <Ranked rows={data.ages} label={(row) => ageLabel(row.key)} ariaLabel="Sales by the buyer's age group" />
        </ChartCard>
      </div>
      <section className="viz-card sales-favourites" aria-label="What each group buys most">
        <h3>What each group buys most</h3>
        {data.favourites.length === 0
          ? <p className="viz-empty">Shows once customers tell their sex or birth year in Account → About you.</p>
          : (
            <table className="viz-table">
              <thead><tr><th>Group</th><th>Buys most</th><th>Share of that group&apos;s sales</th></tr></thead>
              <tbody>{data.favourites.map((row) => <tr key={row.group}><td>{groupLabel(row.group)}</td><td>{row.category}</td><td>{row.share}%</td></tr>)}</tbody>
            </table>
          )}
      </section>
      <p className="viz-footnote">
        Sales here are the products&apos; prices, without shipping or fees. Sex and age come only from customers who chose to give them
        ({c.told}% of buyers in this period), so read those two charts as a sample. Cities typed differently are counted as the delivery city they match.
      </p>
    </>
  );
}
