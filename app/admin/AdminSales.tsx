"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { readApiError } from "../components/form";
import { analyticsRanges, isSalesAnalytics, type AnalyticsRange, type SalesAnalytics, type SalesPoint } from "../lib/analytics";
import { HOLIDAY_WINDOW_DAYS, holidayNames } from "../lib/holidays";

// Admin → Sales: products sold per day, which holidays sell most, and which
// categories sell most. One series per chart, so one colour and no legend.

const rangeLabels: Record<AnalyticsRange, string> = { "30": "Last 30 days", "90": "Last 90 days", "365": "Last 12 months", all: "All time" };
const birr = (value: number) => `${Math.round(value).toLocaleString()} ETB`;
const count = (value: number) => value.toLocaleString();
const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString([], { month: "short", day: "numeric" });
const longDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString([], { dateStyle: "medium" });

/** Width of an element, kept up to date, so SVG text stays at its real size. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    setWidth(Math.floor(element.getBoundingClientRect().width));
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Round axis ticks: 0 and about four steps up to just past the max. */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const whole = Math.max(1, step);
  const ticks: number[] = [];
  for (let value = 0; value < max + whole; value += whole) ticks.push(value);
  return ticks;
}

/** A bar with its data end rounded (4px) and its base square on the baseline. */
function barPath(x: number, y: number, width: number, height: number, horizontal = false): string {
  const r = Math.min(4, width / 2, height);
  if (height <= 0 || width <= 0) return "";
  if (horizontal) {
    // y..y+width is the bar's thickness; x..x+height its length, rounded at the right.
    return `M${x},${y} H${x + height - r} Q${x + height},${y} ${x + height},${y + r} V${y + width - r} Q${x + height},${y + width} ${x + height - r},${y + width} H${x} Z`;
  }
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
}

function ChartCard({ title, subtitle, table, children }: { title: string; subtitle: string; table: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="viz-card">
      <header className="viz-card-head">
        <div><h3>{title}</h3><p>{subtitle}</p></div>
        <button type="button" className="viz-table-toggle" aria-pressed={asTable} onClick={() => setAsTable((value) => !value)}>
          {asTable ? "Show chart" : "Show as table"}
        </button>
      </header>
      {asTable ? <div className="viz-table-wrap">{table}</div> : children}
    </section>
  );
}

function SalesOverTime({ data }: { data: SalesAnalytics }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 260;
  const margin = { top: 14, right: 8, bottom: 28, left: 40 };
  const plotWidth = Math.max(0, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const points = data.series;
  const ticks = niceTicks(Math.max(...points.map((point) => point.items), 0));
  const top = ticks[ticks.length - 1];
  const band = points.length ? plotWidth / points.length : 0;
  const barWidth = Math.max(1, Math.min(22, band - 2)); // at least a 2px gap between bars
  const y = (value: number) => margin.top + plotHeight - (value / top) * plotHeight;
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotWidth / 70))));
  const hovered = hover !== null ? points[hover] : null;
  const unit = data.granularity === "week" ? "week" : "day";

  return (
    <div className="viz-plot" ref={box} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Products sold per ${unit}, ${longDate(data.from)} to ${longDate(data.to)}`}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line className={tick === 0 ? "viz-baseline" : "viz-grid"} x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} />
              <text className="viz-tick" x={margin.left - 7} y={y(tick)} dy="0.32em" textAnchor="end">{count(tick)}</text>
            </g>
          ))}
          {points.map((point, index) => {
            const x = margin.left + index * band + (band - barWidth) / 2;
            const barHeight = y(0) - y(point.items);
            return (
              <g key={point.date}>
                {point.items > 0 && <path className={`viz-bar${hover === index ? " active" : ""}`} d={barPath(x, y(point.items), barWidth, barHeight)} />}
                {index % labelEvery === 0 && (
                  <text className="viz-tick" x={margin.left + index * band + band / 2} y={height - 9} textAnchor="middle">{shortDate(point.date)}</text>
                )}
                {/* Hit target: the whole column, bigger than the bar. */}
                <rect x={margin.left + index * band} y={margin.top} width={band} height={plotHeight} fill="transparent"
                  onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} tabIndex={-1} />
              </g>
            );
          })}
        </svg>
      )}
      {hovered && hover !== null && (
        <div className="viz-tooltip" style={{ left: Math.min(Math.max(margin.left + hover * band + band / 2, 80), width - 80), top: Math.max(y(hovered.items) - 8, 10) }}>
          <b>{data.granularity === "week" ? `Week of ${longDate(hovered.date)}` : longDate(hovered.date)}</b>
          <span><i>Products sold</i> {count(hovered.items)}</span>
          <span><i>Orders</i> {count(hovered.orders)}</span>
          <span><i>Sales</i> {birr(hovered.revenue)}</span>
        </div>
      )}
    </div>
  );
}

type BarRow = { key: string; label: string; sublabel?: string; value: number; note: string; tooltip: ReactNode };

function RankedBars({ rows, ariaLabel }: { rows: BarRow[]; ariaLabel: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const labelWidth = Math.min(170, Math.max(110, width * 0.32));
  const noteWidth = Math.min(150, width * 0.3);
  const rowHeight = 30;
  const thickness = 14;
  const plotWidth = Math.max(10, width - labelWidth - noteWidth - 12);
  const max = Math.max(...rows.map((row) => row.value), 1);
  const height = rows.length * rowHeight + 4;
  const hovered = hover !== null ? rows[hover] : null;

  return (
    <div className="viz-plot" ref={box} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          <line className="viz-baseline" x1={labelWidth} x2={labelWidth} y1={0} y2={height} />
          {rows.map((row, index) => {
            const top = index * rowHeight + (rowHeight - thickness) / 2;
            const length = (row.value / max) * plotWidth;
            return (
              <g key={row.key}>
                <text className="viz-label" x={labelWidth - 9} y={top + thickness / 2} dy="0.32em" textAnchor="end">{row.label}</text>
                {row.value > 0 && <path className={`viz-bar${hover === index ? " active" : ""}`} d={barPath(labelWidth, top, thickness, length, true)} />}
                <text className="viz-value" x={labelWidth + length + 7} y={top + thickness / 2} dy="0.32em">{row.note}</text>
                <rect x={0} y={index * rowHeight} width={width} height={rowHeight} fill="transparent" onMouseEnter={() => setHover(index)} />
              </g>
            );
          })}
        </svg>
      )}
      {hovered && hover !== null && (
        <div className="viz-tooltip" style={{ left: Math.min(labelWidth + 90, width - 90), top: hover * rowHeight + rowHeight + 4 }}>
          {hovered.tooltip}
        </div>
      )}
    </div>
  );
}

export default function AdminSales() {
  const [range, setRange] = useState<AnalyticsRange>("30");
  const [data, setData] = useState<SalesAnalytics | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (selected: AnalyticsRange) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/analytics?range=${selected}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response, "The sales figures couldn't be loaded."));
      const result: unknown = await response.json();
      if (!isSalesAnalytics(result)) throw new Error("The sales figures couldn't be loaded.");
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The sales figures couldn't be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(range); }, [range, load]);

  const bestCategory = data?.categories[0];
  const bestHoliday = data?.holidays.find((holiday) => holiday.items > 0);
  const totalCategoryItems = data?.categories.reduce((sum, category) => sum + category.items, 0) || 0;

  return (
    <section className="viz-root admin-sales" aria-label="Sales dashboard">
      <div className="admin-users-heading">
        <div>
          <p className="eyebrow">Sales dashboard</p>
          <h2>What sells, and when</h2>
          <p>Paid orders and orders placed to pay on delivery. Days are Addis Ababa days; money is in birr.</p>
        </div>
        <div className="viz-ranges" role="group" aria-label="Time range">
          {analyticsRanges.map((option) => (
            <button type="button" key={option} className={range === option ? "selected" : ""} aria-pressed={range === option} onClick={() => setRange(option)}>
              {range === option && <span aria-hidden="true">✓ </span>}{rangeLabels[option]}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="portal-error" role="alert">{error}</p>}
      {!data && loading && <p className="word-card-empty">Loading sales…</p>}

      {data && (
        <div className={`viz-body${loading ? " viz-loading" : ""}`} aria-busy={loading}>
          <div className="viz-tiles">
            <div className="viz-tile"><span>Products sold</span><b>{count(data.totals.items)}</b><small>{rangeLabels[data.range].toLowerCase()}</small></div>
            <div className="viz-tile"><span>Orders</span><b>{count(data.totals.orders)}</b><small>{data.totals.orders ? `${(data.totals.items / data.totals.orders).toFixed(1)} products per order` : "none yet"}</small></div>
            <div className="viz-tile"><span>Sales</span><b>{birr(data.totals.revenue)}</b><small>{data.totals.orders ? `${birr(data.totals.revenue / data.totals.orders)} per order` : "—"}</small></div>
            <div className="viz-tile"><span>Best category</span><b className="viz-tile-text">{bestCategory?.name || "—"}</b><small>{bestCategory ? `${count(bestCategory.items)} sold` : "no sales yet"}</small></div>
            <div className="viz-tile"><span>Best holiday</span><b className="viz-tile-text">{bestHoliday ? holidayNames[bestHoliday.key].en : "—"}</b><small>{bestHoliday ? `${count(bestHoliday.items)} sold in the week before` : "no holiday weeks yet"}</small></div>
            <div className="viz-tile" title={data.soldOut.names.join(", ")}>
              <span>Sold out now</span><b>{count(data.soldOut.count)}</b>
              <small>{data.soldOut.count ? `${data.soldOut.names.slice(0, 2).join(", ")}${data.soldOut.count > 2 ? "…" : ""}` : "everything in stock"}</small>
            </div>
          </div>

          <ChartCard
            title={`Products sold per ${data.granularity === "week" ? "week" : "day"}`}
            subtitle={`${longDate(data.from)} – ${longDate(data.to)}${data.granularity === "week" ? " · weeks start on Monday" : ""}`}
            table={(
              <table className="viz-table">
                <thead><tr><th>{data.granularity === "week" ? "Week of" : "Day"}</th><th>Products sold</th><th>Orders</th><th>Sales</th></tr></thead>
                <tbody>{data.series.filter((point) => point.items > 0).map((point: SalesPoint) => (
                  <tr key={point.date}><td>{longDate(point.date)}</td><td>{count(point.items)}</td><td>{count(point.orders)}</td><td>{birr(point.revenue)}</td></tr>
                ))}</tbody>
              </table>
            )}
          >
            {data.totals.items === 0 ? <p className="viz-empty">No sales in this period yet.</p> : <SalesOverTime data={data} />}
          </ChartCard>

          <div className="viz-grid-2">
            <ChartCard
              title="Holidays that sell most"
              subtitle={`All time · products sold in the ${HOLIDAY_WINDOW_DAYS} days up to each holiday`}
              table={(
                <table className="viz-table">
                  <thead><tr><th>Holiday</th><th>Products sold</th><th>Orders</th><th>Sales</th><th>vs a usual week</th></tr></thead>
                  <tbody>{data.holidays.map((holiday) => (
                    <tr key={holiday.key}><td>{holidayNames[holiday.key].en}</td><td>{count(holiday.items)}</td><td>{count(holiday.orders)}</td><td>{birr(holiday.revenue)}</td><td>{holiday.lift === null ? "—" : `${holiday.lift}×`}</td></tr>
                  ))}</tbody>
                </table>
              )}
            >
              {data.holidays.length === 0 ? (
                <p className="viz-empty">No holiday has come around since the first sale yet. Holidays appear here once their week has passed.</p>
              ) : (
                <RankedBars
                  ariaLabel="Products sold in the week before each holiday"
                  rows={data.holidays.map((holiday) => ({
                    key: holiday.key,
                    label: holidayNames[holiday.key].en,
                    value: holiday.items,
                    note: `${count(holiday.items)}${holiday.lift !== null && holiday.items > 0 ? ` · ${holiday.lift}× usual` : ""}`,
                    tooltip: (
                      <>
                        <b>{holidayNames[holiday.key].en} <span lang="am">· {holidayNames[holiday.key].am}</span></b>
                        <span><i>Products sold</i> {count(holiday.items)}</span>
                        <span><i>Sales</i> {birr(holiday.revenue)}</span>
                        {holiday.lift !== null && <span><i>vs a usual week</i> {holiday.lift}×</span>}
                        {holiday.occurrences.map((occurrence) => (
                          <span key={occurrence.date}><i>{longDate(occurrence.date)}</i> {count(occurrence.items)}</span>
                        ))}
                      </>
                    ),
                  }))}
                />
              )}
            </ChartCard>

            <ChartCard
              title="Categories that sell most"
              subtitle={rangeLabels[data.range]}
              table={(
                <table className="viz-table">
                  <thead><tr><th>Category</th><th>Products sold</th><th>Share</th><th>Sales</th></tr></thead>
                  <tbody>{data.categories.map((category) => (
                    <tr key={category.name}><td>{category.name}</td><td>{count(category.items)}</td><td>{totalCategoryItems ? `${Math.round((category.items / totalCategoryItems) * 100)}%` : "—"}</td><td>{birr(category.revenue)}</td></tr>
                  ))}</tbody>
                </table>
              )}
            >
              {data.categories.length === 0 ? <p className="viz-empty">No sales in this period yet.</p> : (
                <RankedBars
                  ariaLabel="Products sold by category"
                  rows={data.categories.map((category) => ({
                    key: category.name,
                    label: category.name,
                    value: category.items,
                    note: `${count(category.items)} · ${totalCategoryItems ? Math.round((category.items / totalCategoryItems) * 100) : 0}%`,
                    tooltip: (
                      <>
                        <b>{category.name}</b>
                        <span><i>Products sold</i> {count(category.items)}</span>
                        <span><i>Share</i> {totalCategoryItems ? Math.round((category.items / totalCategoryItems) * 100) : 0}%</span>
                        <span><i>Sales</i> {birr(category.revenue)}</span>
                      </>
                    ),
                  }))}
                />
              )}
            </ChartCard>
          </div>
          <p className="viz-footnote">
            &ldquo;vs a usual week&rdquo; compares products sold per day in a holiday&apos;s week with the average day since the first sale ({count(data.sellingDays)} days); 2× means twice as many.
            Eid dates follow the expected moon dates and can differ by a day.
          </p>
        </div>
      )}
    </section>
  );
}
