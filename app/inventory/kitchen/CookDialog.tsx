"use client";

/* app/inventory/kitchen/CookDialog.tsx
 * "Cooked it": shows what will come off the stock and lets the user correct it. */
import { useCallback, useState } from "react";
import { fmtQty, getApiErrorMessage, unitText, type Item } from "../inventoryApi";
import { usageText } from "../itemView";
import { cookDish, cookLines, needText, usable, type Dish, type DishView } from "./kitchenApi";
import { Dialog, ErrorText, ghost, input, primary } from "./ui";

interface Props {
  view: DishView;
  people: number;
  onCooked: (dish: Dish, items: Item[]) => void;
  onClose: () => void;
}

export default function CookDialog({ view, people, onCooked, onClose }: Props) {
  // Things with a usual use start unticked: that use is already counted
  const [lines, setLines] = useState(() =>
    cookLines(view).map((l) => ({ ...l, on: !l.usual, text: String(l.qty) })),
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const close = useCallback(() => !busy && onClose(), [busy, onClose]);

  const patch = (id: number, p: { on?: boolean; text?: string }) =>
    setLines((ls) => ls.map((l) => (l.item.id === id ? { ...l, ...p } : l)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const chosen = lines.filter((l) => l.on && l.text !== "" && Number(l.text) !== 0);
    const bad = chosen.find((l) => !(Number(l.text) > 0) || Number(l.text) > usable(l.item));
    if (bad)
      return setErr(`${bad.item.name}: enter a quantity up to ${fmtQty(usable(bad.item))} ${unitText(bad.item.unit)}.`);
    setBusy(true);
    setErr("");
    try {
      const r = await cookDish(
        view.dish.id,
        chosen.map((l) => ({ item: l.item.id, qty: Number(l.text) })),
      );
      onCooked(r.dish, r.items);
      onClose();
    } catch (ex) {
      setErr(getApiErrorMessage(ex, "Couldn’t save it. Nothing was deducted."));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Cooked ${view.dish.name}`} onClose={close}>
      <form onSubmit={submit} className="mt-1 text-sm text-slate-700">
        <p>
          For {people} {people === 1 ? "person" : "people"}. Correct anything that was different, then confirm.
        </p>
        {view.missing.length > 0 && (
          <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-amber-900">
            Not enough in stock: {view.missing.map(needText).join(", ")}. Only what you have can be deducted.
          </p>
        )}
        {lines.length === 0 ? (
          <p className="mt-3">Nothing to take from the stock. Only the date is saved.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {lines.map((l) => (
              <li key={l.item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <label className="flex min-w-0 flex-1 basis-48 items-center gap-2">
                  <input type="checkbox" checked={l.on} onChange={(e) => patch(l.item.id, { on: e.target.checked })} />
                  <span className="min-w-0">
                    <span className="font-medium text-slate-900">{l.item.name}</span>{" "}
                    <span className="text-xs text-slate-500">
                      {[l.item.variant, l.item.brand].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </label>
                <span className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    disabled={!l.on}
                    aria-label={`Used: ${l.item.name}`}
                    className={`${input} w-24 tabular-nums`}
                    value={l.text}
                    onChange={(e) => patch(l.item.id, { text: e.target.value })}
                  />
                  <span className="w-28 text-xs text-slate-600">
                    of {fmtQty(usable(l.item))} {unitText(l.item.unit)}
                  </span>
                </span>
                {l.usual && (
                  <span className="basis-full text-xs text-slate-600">
                    Already counted in its usual use ({usageText(l.item)}). Tick only if this was extra.
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <ErrorText>{err}</ErrorText>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={close} className={ghost}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={primary}>
            {busy ? "Saving…" : "Confirm"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
