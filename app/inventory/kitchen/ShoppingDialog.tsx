"use client";

/* app/inventory/kitchen/ShoppingDialog.tsx
 * Puts things on the To buy list of a plan. Lines for something that is already
 * in the inventory become a refill of it when they are bought. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { UNITS, fmtQty, getApiErrorMessage, unitText, type Unit } from "../inventoryApi";
import { KITCHEN_NOTE, addBuyLine, createPlan, listPlans, type Plan } from "../planApi";
import { normName, type Want } from "./kitchenApi";
import { Dialog, ErrorText, ghost, input, primary } from "./ui";

const NEW = "new";
const NEW_NAME = "Shopping list";

interface Props {
  title: string;
  wants: Want[];
  onClose: () => void;
}

export default function ShoppingDialog({ title, wants, onClose }: Props) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [target, setTarget] = useState(NEW);
  const [rows, setRows] = useState(() => wants.map((w) => ({ ...w, on: true, text: String(w.qty), error: "" })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ id: number; name: string; count: number } | null>(null);
  const close = useCallback(() => !busy && onClose(), [busy, onClose]);

  useEffect(() => {
    let active = true;
    listPlans()
      .then((all) => {
        if (!active) return;
        const open = all.filter((p) => p.status !== "DONE");
        setPlans(open);
        const usual = open.find((p) => normName(p.name) === normName(NEW_NAME));
        setTarget(usual ? String(usual.id) : NEW);
      })
      .catch((e) => active && setErr(getApiErrorMessage(e, "Couldn’t load your plans.")));
    return () => {
      active = false;
    };
  }, []);

  const plan = plans?.find((p) => String(p.id) === target) ?? null;
  /** Something that is waiting on the chosen list already. */
  const listed = (w: Want) =>
    plan?.lines.find(
      (l) =>
        l.source === "BUY" &&
        !l.added_to_inventory &&
        (w.item ? l.restock_item === w.item.id : !l.done && normName(l.name) === normName(w.name)),
    );
  const chosen = rows.filter((r) => r.on && !listed(r));

  const patch = (key: string, p: Partial<(typeof rows)[number]>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (chosen.some((r) => !(Number(r.text) > 0))) return setErr("Every ticked line needs a quantity.");
    setBusy(true);
    setErr("");
    let to = plan;
    try {
      if (!to) {
        to = await createPlan({ name: NEW_NAME, kind: "OTHER", start_date: null, end_date: null, organisation: null });
        const made = to;
        setPlans((ps) => [...(ps ?? []), made]);
        setTarget(String(made.id)); // a retry adds to this one, not to another new list
      }
    } catch (ex) {
      setErr(getApiErrorMessage(ex, "Couldn’t create the list."));
      setBusy(false);
      return;
    }
    let count = 0;
    let failed = false;
    for (const r of chosen) {
      try {
        await addBuyLine(to.id, {
          name: r.name,
          qty: r.text,
          unit: r.unit,
          est_rate: r.item?.rate ?? null,
          notes: KITCHEN_NOTE,
          ...(r.item && { restock_item: r.item.id }),
        });
        count++;
        patch(r.key, { on: false, error: "" });
      } catch (ex) {
        failed = true;
        patch(r.key, { error: getApiErrorMessage(ex, "Couldn’t add this one.") });
      }
    }
    setBusy(false);
    if (failed) setErr(`${count} added. The ones marked below were not.`);
    else setDone({ id: to.id, name: to.name, count });
  }

  if (done)
    return (
      <Dialog title={title} onClose={onClose}>
        <p role="status" className="mt-2 text-sm text-slate-700">
          Added {done.count} thing{done.count === 1 ? "" : "s"} to {done.name}. Tick them there when you have bought them, and
          they go into your stock.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={ghost}>
            Close
          </button>
          <Link href={`/inventory/plans/${done.id}`} className={primary}>
            Open the list
          </Link>
        </div>
      </Dialog>
    );

  return (
    <Dialog title={title} onClose={close}>
      <form onSubmit={submit} className="mt-3 text-sm text-slate-700">
        <label className="block">
          <span className="mb-1 block">Add to the To buy list of</span>
          <select
            className={`${input} w-full sm:w-80`}
            value={target}
            disabled={plans === null || busy}
            onChange={(e) => setTarget(e.target.value)}
          >
            {(plans ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value={NEW}>New plan: {NEW_NAME}</option>
          </select>
        </label>

        <ul className="mt-3 max-h-[50vh] divide-y divide-slate-100 overflow-y-auto">
          {rows.map((r) => {
            const on = listed(r);
            return (
              <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <label className="flex min-w-0 flex-1 basis-40 items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!!on || busy}
                    checked={r.on && !on}
                    onChange={(e) => patch(r.key, { on: e.target.checked })}
                  />
                  <span className="font-medium text-slate-900">{r.name}</span>
                </label>
                {on ? (
                  <span className="text-xs text-slate-600">
                    Already on it: {fmtQty(on.qty)} {unitText(on.unit)}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      aria-label={`Buy: ${r.name}`}
                      disabled={!r.on || busy}
                      className={`${input} w-24 tabular-nums`}
                      value={r.text}
                      onChange={(e) => patch(r.key, { text: e.target.value })}
                    />
                    {r.item ? (
                      <span className="w-14">{unitText(r.unit)}</span>
                    ) : (
                      <select
                        aria-label={`Unit: ${r.name}`}
                        disabled={!r.on || busy}
                        className={input}
                        value={r.unit}
                        onChange={(e) => patch(r.key, { unit: e.target.value as Unit })}
                      >
                        {UNITS.map((u) => (
                          <option key={u.value} value={u.value}>
                            {unitText(u.value)}
                          </option>
                        ))}
                      </select>
                    )}
                  </span>
                )}
                {!r.item && !on && (
                  <span className="basis-full text-xs text-slate-600">
                    Not in your inventory yet. When it is bought, use Add to inventory on the plan.
                  </span>
                )}
                {r.error && <span className="basis-full text-xs text-rose-700">{r.error}</span>}
              </li>
            );
          })}
        </ul>

        <ErrorText>{err}</ErrorText>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={close} className={ghost}>
            Cancel
          </button>
          <button type="submit" disabled={busy || plans === null || chosen.length === 0} className={primary}>
            {busy ? "Adding…" : `Add ${chosen.length} to the list`}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
