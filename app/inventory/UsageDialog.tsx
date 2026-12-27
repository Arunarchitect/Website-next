"use client";

/* app/inventory/UsageDialog.tsx
 * Asks what was really used since the last confirmation. The usual amount is
 * filled in; change Used or Left before confirming. Nothing is saved before that. */
import { useEffect, useState } from "react";
import { fmtDay, fmtQty, getApiErrorMessage, stockAction, unitText, type Item } from "./inventoryApi";
import { round3, usageInfo, usageText } from "./itemView";

const input =
  "w-24 rounded border border-slate-300 bg-white px-2 py-1.5 text-sm tabular-nums text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-300";
const ghost =
  "rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60";
const primary = "rounded bg-slate-800 px-4 py-1.5 text-sm text-white hover:bg-slate-900 disabled:opacity-60";

interface Entry {
  used: string;
  left: string;
}

interface Props {
  /** Items whose usual use is due. Shrinks as they are confirmed. */
  items: Item[];
  onChanged: (item: Item) => void;
  onClose: () => void;
}

export default function UsageDialog({ items, onChanged, onClose }: Props) {
  const [typed, setTyped] = useState<Record<number, Entry>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const entry = (i: Item): Entry => {
    const u = usageInfo(i);
    return typed[i.id] ?? { used: String(u?.used ?? 0), left: String(u?.left ?? 0) };
  };

  /** Used and Left always add up to what was in stock. */
  function change(i: Item, field: keyof Entry, value: string) {
    const have = Number(i.qty_have);
    const other = value === "" ? "" : String(round3(have - Number(value)));
    setTyped((t) => ({
      ...t,
      [i.id]: field === "used" ? { used: value, left: other } : { left: value, used: other },
    }));
    setErrors((e) => ({ ...e, [i.id]: "" }));
  }

  function problem(i: Item): string {
    const { used, left } = entry(i);
    if (used === "" || left === "") return "Enter how much was used, or how much is left.";
    if (Number(used) < 0) return "That is more than was in stock. Use Recount or Refill for this item.";
    if (Number(left) < 0) return `Only ${fmtQty(i.qty_have)} ${unitText(i.unit)} was in stock.`;
    return "";
  }

  async function confirm(list: Item[]) {
    setBusy(true);
    let failed = 0;
    for (const i of list) {
      const u = usageInfo(i);
      if (!u || !i.use_since) continue;
      const bad = problem(i);
      if (bad) {
        setErrors((e) => ({ ...e, [i.id]: bad }));
        failed++;
        continue;
      }
      try {
        const s = await stockAction(i.id, "confirm-use", {
          since: i.use_since,
          upto: u.upto,
          qty: entry(i).used,
        });
        onChanged(s.item);
      } catch (e) {
        setErrors((x) => ({ ...x, [i.id]: getApiErrorMessage(e, "Couldn’t save this one.") }));
        failed++;
      }
    }
    setBusy(false);
    if (failed === 0 && list.length === items.length) onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirm usual use"
        className="my-2 w-full max-w-2xl rounded-lg bg-white p-4 shadow-xl sm:my-6 sm:p-5"
      >
        <h2 className="text-lg font-semibold text-slate-900">Confirm what was used</h2>
        <p className="mt-1 text-sm text-slate-600">
          The usual amount is filled in. Change Used or Left if it was different. Stock changes only when you confirm.
        </p>

        {items.length === 0 && <p className="mt-4 text-sm text-slate-700">Nothing left to confirm.</p>}
        <ul className="mt-3 divide-y divide-slate-200">
          {items.map((i) => {
            const u = usageInfo(i);
            if (!u) return null;
            const unit = unitText(i.unit);
            const e = entry(i);
            return (
              <li key={i.id} className="py-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <p className="font-medium text-slate-900">
                      {i.name}
                      {i.variant && <span className="font-normal text-slate-500"> {i.variant}</span>}
                    </p>
                    <p className="text-xs text-slate-600">
                      {usageText(i)} · {fmtDay(i.use_since)} to {fmtDay(u.upto)}
                      {u.periods > 1 && ` (${u.periods} times)`}
                    </p>
                    <p className="text-xs text-slate-600">
                      Had {fmtQty(i.qty_have)} {unit}
                    </p>
                  </div>
                  <label className="text-xs text-slate-600">
                    <span className="mb-0.5 block">Used ({unit})</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      aria-label={`Used: ${i.name}`}
                      className={input}
                      value={e.used}
                      onChange={(x) => change(i, "used", x.target.value)}
                    />
                  </label>
                  <label className="text-xs text-slate-600">
                    <span className="mb-0.5 block">Left ({unit})</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      aria-label={`Left: ${i.name}`}
                      className={input}
                      value={e.left}
                      onChange={(x) => change(i, "left", x.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    className={ghost}
                    aria-label={`Confirm ${i.name}`}
                    onClick={() => confirm([i])}
                  >
                    Confirm
                  </button>
                </div>
                {errors[i.id] && (
                  <p role="alert" className="mt-1 text-sm text-rose-700">
                    {errors[i.id]}
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className={ghost}>
            {items.length === 0 ? "Close" : "Later"}
          </button>
          {items.length > 1 && (
            <button type="button" disabled={busy} onClick={() => confirm(items)} className={primary}>
              {busy ? "Saving…" : `Confirm all ${items.length}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
