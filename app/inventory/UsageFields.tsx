"use client";

/* app/inventory/UsageFields.tsx
 * "0.5 kg every 3 days": the usual use of a consumable. Used by the item form
 * and the stock dialog. */
import { useState } from "react";
import { unitText } from "./inventoryApi";
import { USE_PERIODS } from "./itemView";

const input =
  "rounded border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-300";

export interface UsageValue {
  use_qty: string | null;
  use_every_days: number | null;
}

/** Blank quantity turns usual use off. */
export const cleanUsage = (v: UsageValue): UsageValue =>
  v.use_qty === null || v.use_qty === "" || Number(v.use_qty) === 0
    ? { use_qty: null, use_every_days: null }
    : { use_qty: v.use_qty, use_every_days: v.use_every_days || 1 };

export default function UsageFields({
  value,
  unit,
  onChange,
}: {
  value: UsageValue;
  unit: string;
  onChange: (v: UsageValue) => void;
}) {
  const every = value.use_every_days;
  const [custom, setCustom] = useState(every !== null && !USE_PERIODS.some((p) => p.days === every));

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        aria-label={`Usual use (${unitText(unit)})`}
        placeholder="0"
        className={`${input} w-24`}
        value={value.use_qty === null || value.use_qty === "" ? "" : value.use_qty}
        onChange={(e) => onChange({ use_qty: e.target.value || null, use_every_days: every ?? 1 })}
      />
      <span>{unitText(unit)} every</span>
      <select
        aria-label="How often"
        className={input}
        value={custom ? "custom" : String(every ?? 1)}
        onChange={(e) => {
          setCustom(e.target.value === "custom");
          if (e.target.value !== "custom") onChange({ ...value, use_every_days: Number(e.target.value) });
        }}
      >
        {USE_PERIODS.map((p) => (
          <option key={p.days} value={p.days}>
            {p.label}
          </option>
        ))}
        <option value="custom">Other…</option>
      </select>
      {custom && (
        <label className="flex items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={366}
            step={1}
            aria-label="Number of days"
            className={`${input} w-20`}
            value={every ?? ""}
            onChange={(e) => onChange({ ...value, use_every_days: e.target.value === "" ? null : Number(e.target.value) })}
          />
          days
        </label>
      )}
    </div>
  );
}
