"use client";

/* app/inventory/plans/RefillDialog.tsx
 * A shopping line was bought: adds it to the stock of its item, with the real
 * price and expiry, and ticks the line. */
import { useState } from "react";
import { addDays, fmtQty, getApiErrorMessage, money, todayISO, unitShort, unitText } from "../inventoryApi";
import { field, ghostBtn, primaryBtn, refillLine, type PlanLine } from "../planApi";
import { Modal } from "./PlanDialogs";

interface Props {
  line: PlanLine;
  onDone: (message: string) => void;
  /** Ticks the line only. Missing when it is ticked already. */
  onTickOnly?: () => void;
  onClose: () => void;
}

export default function RefillDialog({ line, onDone, onTickOnly, onClose }: Props) {
  const item = line.restock!;
  const today = todayISO();
  const expiryFor = (bought: string) =>
    bought && item.shelf_life_days !== null ? addDays(bought, item.shelf_life_days) : "";
  const [f, setF] = useState({
    qty: String(Number(line.qty)),
    price: line.est_rate === null ? "" : String(Math.round(Number(line.est_rate) * Number(line.qty) * 100) / 100),
    bought: today,
    expiry: expiryFor(today),
    shop: "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const patch = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  const unit = unitText(line.unit);
  const per = unitShort(line.unit) || "unit";
  const rate = Number(f.price) > 0 && Number(f.qty) > 0 ? Number(f.price) / Number(f.qty) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(Number(f.qty) > 0)) return setErr("Enter how much you bought.");
    if (f.price !== "" && !(Number(f.price) >= 0)) return setErr("Enter a valid price.");
    if (f.expiry && f.bought && f.expiry < f.bought) return setErr("The expiry is before the date you bought it.");
    setBusy(true);
    setErr("");
    try {
      await refillLine(line.id, {
        qty_bought: f.qty,
        price_paid: f.price === "" ? null : f.price,
        bought_on: f.bought || today,
        expiry: f.expiry || null,
        shop: f.shop.trim(),
      });
      onDone(`Added ${fmtQty(f.qty)} ${unit} to the stock of ${line.name}.`);
    } catch (ex) {
      setErr(getApiErrorMessage(ex, "Couldn’t add the refill."));
      setBusy(false);
    }
  }

  return (
    <Modal title={`Bought ${line.name}`} onClose={() => !busy && onClose()}>
      <form onSubmit={submit} className="space-y-3 text-sm text-slate-700">
        <p>
          Goes to the stock of {item.code} in {item.project_name}, which now has {fmtQty(item.qty_have)} {unit}.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="mb-1 block">Quantity ({unit})</span>
            <input
              autoFocus
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              className={`${field} w-full`}
              value={f.qty}
              onChange={(e) => patch({ qty: e.target.value })}
            />
          </label>
          <label>
            <span className="mb-1 block">Total paid (₹)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              className={`${field} w-full`}
              value={f.price}
              onChange={(e) => patch({ price: e.target.value })}
            />
          </label>
          {item.is_consumable && (
            <>
              <label>
                <span className="mb-1 block">Bought on</span>
                <input
                  type="date"
                  className={`${field} w-full`}
                  value={f.bought}
                  onChange={(e) =>
                    patch({
                      bought: e.target.value,
                      ...(item.shelf_life_days !== null && { expiry: expiryFor(e.target.value) }),
                    })
                  }
                />
              </label>
              <label>
                <span className="mb-1 block">Expiry</span>
                <input
                  type="date"
                  className={`${field} w-full`}
                  value={f.expiry}
                  onChange={(e) => patch({ expiry: e.target.value })}
                />
              </label>
              <label className="col-span-2">
                <span className="mb-1 block">Shop</span>
                <input
                  maxLength={100}
                  className={`${field} w-full`}
                  value={f.shop}
                  onChange={(e) => patch({ shop: e.target.value })}
                />
              </label>
            </>
          )}
        </div>
        {rate !== null && (
          <p>
            {money(rate)} / {per}
            {item.rate !== null && `, last time ${money(item.rate)} / ${per}`}
          </p>
        )}
        {err && (
          <p role="alert" className="text-rose-700">
            {err}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" disabled={busy} onClick={onClose} className={ghostBtn}>
            Cancel
          </button>
          {onTickOnly && (
            <button type="button" disabled={busy} onClick={onTickOnly} className={ghostBtn}>
              Only tick it
            </button>
          )}
          <button type="submit" disabled={busy} className={primaryBtn}>
            {busy ? "Adding…" : "Add to stock"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
