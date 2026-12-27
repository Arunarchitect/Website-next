"use client";

/* app/inventory/kitchen/DishForm.tsx: add or edit a dish and its ingredients. */
import { useCallback, useState } from "react";
import { UNITS, getApiErrorMessage, unitText, type Item, type Unit } from "../inventoryApi";
import { factor, normName, saveDish, unitsLike, type Dish, type Ingredient } from "./kitchenApi";
import { Dialog, ErrorText, ghost, input, primary } from "./ui";

type Row = Omit<Ingredient, "qty"> & { key: number; qty: string };

let nextKey = 1;
const blankRow = (): Row => ({ key: nextKey++, item: null, name: "", qty: "", unit: "G", optional: false });

interface Props {
  dish: Dish | null;
  projectId: number;
  pantry: Item[];
  people: number;
  onSaved: (d: Dish) => void;
  onClose: () => void;
}

export default function DishForm({ dish, projectId, pantry, people, onSaved, onClose }: Props) {
  const [name, setName] = useState(dish?.name ?? "");
  const [servings, setServings] = useState(String(dish?.servings ?? people));
  const [notes, setNotes] = useState(dish?.notes ?? "");
  const [rows, setRows] = useState<Row[]>(() =>
    dish
      ? dish.ingredients.map((i) => ({
          ...i,
          name: pantry.find((p) => p.id === i.item)?.name ?? i.name,
          key: nextKey++,
          qty: i.qty === null ? "" : String(Number(i.qty)),
        }))
      : [blankRow(), blankRow(), blankRow()],
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const snapshot = JSON.stringify([name, servings, notes, rows]);
  const [initial] = useState(snapshot);
  const close = useCallback(() => {
    if (!busy && (snapshot === initial || window.confirm("Discard your changes?"))) onClose();
  }, [busy, snapshot, initial, onClose]);

  const patch = (key: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  /** Typing the name of something in the inventory links it and fits the unit. */
  function rename(row: Row, value: string) {
    const same = pantry.filter((i) => normName(i.name) === normName(value));
    const item = same.find((i) => factor(i.unit, row.unit) !== null) ?? same[0];
    patch(row.key, {
      name: value,
      item: item?.id ?? null,
      ...(item && factor(item.unit, row.unit) === null && { unit: item.unit }),
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const used = rows.filter((r) => r.name.trim());
    if (!name.trim()) return setErr("Give the dish a name.");
    if (!(Number(servings) >= 1)) return setErr("Enter for how many people the quantities are.");
    if (used.length === 0) return setErr("Add at least one ingredient.");
    if (rows.some((r) => !r.name.trim() && r.qty)) return setErr("One ingredient has a quantity but no name.");
    if (used.some((r) => r.qty !== "" && !(Number(r.qty) > 0))) return setErr("Quantities must be more than 0.");
    setBusy(true);
    setErr("");
    try {
      const saved = await saveDish(
        {
          project: projectId,
          name: name.trim(),
          servings: Math.round(Number(servings)),
          notes: notes.trim(),
          ingredients: used.map((r) => ({
            item: r.item,
            name: r.name.trim(),
            qty: r.qty === "" ? null : r.qty,
            unit: r.unit,
            optional: r.optional,
          })),
        },
        dish?.id,
      );
      onSaved(saved);
      onClose();
    } catch (ex) {
      setErr(getApiErrorMessage(ex, "Couldn’t save the dish."));
      setBusy(false);
    }
  }

  return (
    <Dialog title={dish ? `Edit ${dish.name}` : "Add dish"} onClose={close}>
      <form onSubmit={submit} className="mt-3 space-y-3 text-sm text-slate-700">
        <div className="flex flex-wrap gap-3">
          <label className="min-w-0 flex-1 basis-60">
            <span className="mb-1 block">Dish</span>
            <input autoFocus maxLength={150} className={`${input} w-full`} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            <span className="mb-1 block">Quantities are for</span>
            <input
              type="number"
              min={1}
              max={1000}
              step={1}
              aria-label="Number of people"
              className={`${input} w-20`}
              value={servings}
              onChange={(e) => setServings(e.target.value)}
            />{" "}
            people
          </label>
        </div>

        <fieldset>
          <legend className="mb-1">Ingredients</legend>
          <datalist id="kitchen-pantry">
            {[...new Set(pantry.map((i) => i.name))].map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <ul className="space-y-2">
            {rows.map((r, n) => {
              const item = pantry.find((i) => i.id === r.item);
              return (
                <li key={r.key} className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2">
                  <input
                    aria-label={`Ingredient ${n + 1}`}
                    list="kitchen-pantry"
                    placeholder="Rice, coconut, salt…"
                    className={`${input} min-w-0 flex-1 basis-40`}
                    value={r.name}
                    onChange={(e) => rename(r, e.target.value)}
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    aria-label={`Quantity ${n + 1}`}
                    placeholder="to taste"
                    className={`${input} w-24`}
                    value={r.qty}
                    onChange={(e) => patch(r.key, { qty: e.target.value })}
                  />
                  <select
                    aria-label={`Unit ${n + 1}`}
                    className={input}
                    value={r.unit}
                    onChange={(e) => patch(r.key, { unit: e.target.value as Unit })}
                  >
                    {(item ? unitsLike(item.unit) : UNITS).map((u) => (
                      <option key={u.value} value={u.value}>
                        {unitText(u.value)}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={r.optional} onChange={(e) => patch(r.key, { optional: e.target.checked })} />
                    Optional
                  </label>
                  <button
                    type="button"
                    className="text-xs text-rose-700 underline"
                    aria-label={`Remove ingredient ${n + 1}`}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    Remove
                  </button>
                  {r.name.trim() && !item && (
                    <span className="basis-full text-xs text-amber-800">
                      Not among your consumables, so it shows as missing until you add it there with this name.
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <button type="button" className={`${ghost} mt-2`} onClick={() => setRows((rs) => [...rs, blankRow()])}>
            Add ingredient
          </button>
          <p className="mt-1 text-xs text-slate-600">Leave a quantity blank for “to taste”.</p>
        </fieldset>

        <label className="block">
          <span className="mb-1 block">How to make it (optional)</span>
          <textarea rows={4} className={`${input} w-full`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>

        <ErrorText>{err}</ErrorText>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={close} className={ghost}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={primary}>
            {busy ? "Saving…" : dish ? "Save changes" : "Add dish"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
