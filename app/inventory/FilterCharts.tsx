"use client";

/* app/inventory/FilterCharts.tsx
 * Bar charts that are also the filters: click a bar to filter, click it again
 * to clear. Plain HTML bars, so there is no chart library to download. */
import { memo } from "react";
import { money } from "./inventoryApi";
import type { Bar, Facet, Filters, Metric } from "./itemView";

interface ChartProps {
  title: string;
  bars: Bar[];
  selected: string;
  metric: Metric;
  onSelect: (key: string) => void;
  /** Bars to show under the selected one (subcategories). */
  children?: React.ReactNode;
  nested?: boolean;
}

const valueText = (b: Bar, metric: Metric) => (metric === "cost" ? money(b.cost) : String(b.items));

function BarChart({ title, bars, selected, metric, onSelect, children, nested }: ChartProps) {
  const max = Math.max(...bars.map((b) => b[metric]), 1);
  return (
    <ul aria-label={title} className={nested ? "ml-2 border-l border-slate-200 pl-2" : ""}>
      {bars.map((b) => {
        const on = selected === b.key;
        const dim = selected !== "" && !on;
        return (
          <li key={b.key}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(on ? "" : b.key)}
              title={`${b.label}: ${b.items} item${b.items === 1 ? "" : "s"}${b.cost ? `, ${money(b.cost)}` : ""}`}
              className={`block w-full rounded px-1.5 py-1 text-left hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                on ? "bg-blue-50" : ""
              }`}
            >
              <span className="flex items-baseline justify-between gap-2 text-xs leading-4">
                <span className={`truncate ${on ? "font-semibold text-slate-900" : "text-slate-700"}`}>{b.label}</span>
                <span className={`shrink-0 tabular-nums ${on ? "font-semibold text-slate-900" : "text-slate-600"}`}>
                  {valueText(b, metric)}
                  {on && <span aria-hidden="true"> ✕</span>}
                </span>
              </span>
              <span aria-hidden="true" className="mt-0.5 block h-1.5">
                <span
                  className={`block h-full rounded-r ${dim ? "bg-blue-200" : "bg-blue-600"}`}
                  style={{ width: `${(b[metric] / max) * 100}%`, minWidth: b[metric] > 0 ? 2 : 0 }}
                />
              </span>
            </button>
            {on && children}
          </li>
        );
      })}
    </ul>
  );
}

interface Props {
  charts: Record<Facet, Bar[]>;
  filters: Filters;
  metric: Metric;
  loading: boolean;
  onMetric: (m: Metric) => void;
  onFilter: (patch: Partial<Filters>) => void;
}

function FilterCharts({ charts, filters, metric, loading, onMetric, onFilter }: Props) {
  const heading = "text-xs font-semibold text-slate-900";

  if (loading)
    return (
      <div aria-hidden="true" className="animate-pulse space-y-3 p-1">
        {[90, 70, 55, 45, 35, 25, 20].map((w) => (
          <div key={w} className="space-y-1">
            <div className="h-2.5 w-20 rounded bg-slate-100" />
            <div className="h-1.5 rounded bg-slate-200" style={{ width: `${w}%` }} />
          </div>
        ))}
      </div>
    );

  return (
    <div className="space-y-3">
      <section>
        <div className="mb-1 flex items-center justify-between gap-2 px-1.5">
          <h2 className={heading}>Category</h2>
          <div role="group" aria-label="Bars show" className="flex overflow-hidden rounded border border-slate-300 text-xs">
            {(["items", "cost"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={metric === m}
                onClick={() => onMetric(m)}
                className={`px-2 py-0.5 ${metric === m ? "bg-slate-800 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
              >
                {m === "items" ? "Items" : "Cost"}
              </button>
            ))}
          </div>
        </div>
        <BarChart
          title="Category"
          bars={charts.category}
          selected={filters.category}
          metric={metric}
          onSelect={(category) => onFilter({ category, subcategory: "" })}
        >
          {charts.subcategory.some((b) => b.key !== "none") && (
            <BarChart
              nested
              title="Subcategory"
              bars={charts.subcategory}
              selected={filters.subcategory}
              metric={metric}
              onSelect={(subcategory) => onFilter({ subcategory })}
            />
          )}
        </BarChart>
        {charts.category.length === 0 && <p className="px-1.5 text-xs text-slate-600">Nothing to show.</p>}
      </section>

      {charts.custodian.length > 0 && (
        <section>
          <h2 className={`${heading} mb-1 px-1.5`}>Custodian</h2>
          <BarChart
            title="Custodian"
            bars={charts.custodian}
            selected={filters.custodian}
            metric={metric}
            onSelect={(custodian) => onFilter({ custodian })}
          />
        </section>
      )}

      {charts.condition.length > 0 && (
        <section>
          <h2 className={`${heading} mb-1 px-1.5`}>Condition</h2>
          <BarChart
            title="Condition"
            bars={charts.condition}
            selected={filters.condition}
            metric={metric}
            onSelect={(condition) => onFilter({ condition })}
          />
        </section>
      )}
    </div>
  );
}

export default memo(FilterCharts);
