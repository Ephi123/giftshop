"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

// Charts shared by Admin → Sales and the shop owner's dashboard. One series per chart,
// so one colour (the validated viz bar colours) and no legend; each has a table view.

/** Width of an element, kept up to date, so SVG text stays at its real size. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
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
export function niceTicks(max: number): number[] {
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
export function barPath(x: number, y: number, width: number, height: number, horizontal = false): string {
  const r = Math.min(4, width / 2, height);
  if (height <= 0 || width <= 0) return "";
  if (horizontal) {
    // y..y+width is the bar's thickness; x..x+height its length, rounded at the right.
    return `M${x},${y} H${x + height - r} Q${x + height},${y} ${x + height},${y + r} V${y + width - r} Q${x + height},${y + width} ${x + height - r},${y + width} H${x} Z`;
  }
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
}

export function ChartCard({ title, subtitle, table, children, labels = ["Show chart", "Show as table"] }: {
  title: string; subtitle: string; table: ReactNode; children: ReactNode; labels?: [string, string];
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="viz-card">
      <header className="viz-card-head">
        <div><h3>{title}</h3><p>{subtitle}</p></div>
        <button type="button" className="viz-table-toggle" aria-pressed={asTable} onClick={() => setAsTable((value) => !value)}>
          {asTable ? labels[0] : labels[1]}
        </button>
      </header>
      {asTable ? <div className="viz-table-wrap">{table}</div> : children}
    </section>
  );
}

export type BarRow = { key: string; label: string; sublabel?: string; value: number; note: string; tooltip: ReactNode };

export function RankedBars({ rows, ariaLabel }: { rows: BarRow[]; ariaLabel: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const labelWidth = Math.min(170, Math.max(110, width * 0.32));
  const noteWidth = Math.min(150, width * 0.3);
  const rowHeight = 30;
  const thickness = 14;
  const plotWidth = Math.max(10, width - labelWidth - noteWidth - 12);
  // Long names are cut to fit beside the bars; the full name is in the tooltip and the table.
  const fit = Math.max(6, Math.floor((labelWidth - 14) / 6.4));
  const short = (label: string) => (label.length > fit ? `${label.slice(0, fit - 1).trimEnd()}…` : label);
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
                <text className="viz-label" x={labelWidth - 9} y={top + thickness / 2} dy="0.32em" textAnchor="end">{short(row.label)}<title>{row.label}</title></text>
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


export type ColumnRow = { key: string; label: string; value: number; tooltip: ReactNode };

/** Upright bars along a time axis (days, weekdays, hours), with a tooltip on hover. */
export function ColumnBars({ rows, ariaLabel, tick = (value: number) => value.toLocaleString(), height = 220 }: {
  rows: ColumnRow[]; ariaLabel: string; tick?: (value: number) => string; height?: number;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const margin = { top: 14, right: 8, bottom: 28, left: 52 };
  const plotWidth = Math.max(0, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const ticks = niceTicks(Math.max(...rows.map((row) => row.value), 0));
  const top = ticks[ticks.length - 1];
  const band = rows.length ? plotWidth / rows.length : 0;
  const barWidth = Math.max(1, Math.min(22, band - 2)); // at least a 2px gap between bars
  const y = (value: number) => margin.top + plotHeight - (value / top) * plotHeight;
  const labelEvery = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(plotWidth / 46))));
  const hovered = hover !== null ? rows[hover] : null;

  return (
    <div className="viz-plot" ref={box} onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {ticks.map((value) => (
            <g key={value}>
              <line className={value === 0 ? "viz-baseline" : "viz-grid"} x1={margin.left} x2={width - margin.right} y1={y(value)} y2={y(value)} />
              <text className="viz-tick" x={margin.left - 7} y={y(value)} dy="0.32em" textAnchor="end">{tick(value)}</text>
            </g>
          ))}
          {rows.map((row, index) => {
            const x = margin.left + index * band + (band - barWidth) / 2;
            return (
              <g key={row.key}>
                {row.value > 0 && <path className={`viz-bar${hover === index ? " active" : ""}`} d={barPath(x, y(row.value), barWidth, y(0) - y(row.value))} />}
                {index % labelEvery === 0 && (
                  <text className="viz-tick" x={margin.left + index * band + band / 2} y={height - 9} textAnchor="middle">{row.label}</text>
                )}
                {/* Hit target: the whole column, bigger than the bar. */}
                <rect x={margin.left + index * band} y={margin.top} width={band} height={plotHeight} fill="transparent"
                  onMouseEnter={() => setHover(index)} onClick={() => setHover(index)} />
              </g>
            );
          })}
        </svg>
      )}
      {hovered && hover !== null && (
        <div className="viz-tooltip" style={{ left: Math.min(Math.max(margin.left + hover * band + band / 2, 80), width - 80), top: Math.max(y(hovered.value) - 8, 10) }}>
          {hovered.tooltip}
        </div>
      )}
    </div>
  );
}
