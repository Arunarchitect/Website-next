"use client";

/* app/inventory/StockDialog.tsx
 * Stock of one consumable: refill, recount, use, throw away, plus every refill
 * with its own price and expiry, and the history. */
import { useEffect, useState } from "react";
import {
  addDays,
  deleteBatch,
  fmtDate,
  fmtQty,
  getApiErrorMessage,
  getStock,
  money,
  stockAction,
  todayISO,
  unitShort,
  unitText,
  updateBatch,
  updateItem,
  type Item,
  type Stock,
  type StockBatch,
} from "./inventoryApi";
import { expiryInfo, usageInfo, usageText } from "./itemView";
import UsageFields, { cleanUsage, type UsageValue } from "./UsageFields";

type Mode = "refill" | "recount" | "use" | "waste";

const MODES: { key: Mode; label: string; hint: string; submit: string }[] = [
  { key: "refill", label: "Refill", hint: "You bought more.", submit: "Add refill" },
  { key: "recount", label: "Recount", hint: "Look at what is left and type it. A rough figure is fine.", submit: "Save count" },
  { key: "use", label: "Use", hint: "Something extra, on top of the usual use. Taken from the earliest expiry first.", submit: "Take out" },
  { key: "waste", label: "Throw away", hint: "Expired, spoiled or spilled.", submit: "Throw away" },
];

const MOVE_LABEL: Record<string, string> = {
  REFILL: "Refill",
  USE: "Used",
  WASTE: "Thrown away",
  RECOUNT: "Recount",
};

const input =
  "w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-300";
const ghost =
  "rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60";
const primary = "rounded bg-slate-800 px-4 py-1.5 text-sm text-white hover:bg-slate-900 disabled:opacity-60";

const plain = (v: string | null) => (v === null ? "" : String(Number(v)));

interface Form {
  qty: string;
  price: string;
  bought: string;
  expiry: string;
  shop: string;
  note: string;
  batch: string; // "" = earliest expiry first
}

function emptyForm(item: Item): Form {
  const bought = todayISO();
  return {
    qty: "",
    price: "",
    bought,
    expiry: item.shelf_life_days === null ? "" : addDays(bought, item.shelf_life_days),
    shop: "",
    note: "",
    batch: "",
  };
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-slate-600">
      <span className="mb-0.5 block">{label}</span>
      {children}
    </label>
  );
}

export function ExpiryText({ date }: { date: string | null }) {
  const e = expiryInfo(date);
  if (!e) return <span className="text-slate-500">No expiry</span>;
  const tone = e.level === "expired" ? "font-semibold text-rose-700" : e.level === "soon" ? "font-semibold text-amber-800" : "text-slate-700";
  return (
    <span className={tone} title={fmtDate(date)}>
      {e.text}
    </span>
  );
}

interface Props {
  item: Item;
  canEdit: boolean;
  /** Called with the fresh item after every change, so the table follows. */
  onChanged: (item: Item) => void;
  /** Opens the window that confirms the usual use. */
  onReviewUse: () => void;
  onClose: () => void;
}

export default function StockDialog({ item: opened, canEdit, onChanged, onReviewUse, onClose }: Props) {
  const [stock, setStock] = useState<Stock | null>(null);
  const [mode, setMode] = useState<Mode>("refill");
  const [f, setF] = useState<Form>(() => emptyForm(opened));
  const [editing, setEditing] = useState<StockBatch | null>(null);
  const [usage, setUsage] = useState<UsageValue | null>(null); // being edited
  const [showEmpty, setShowEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  const item = stock?.item ?? opened;
  const unit = unitText(item.unit);
  const use = usageInfo(item);
  const per = unitShort(item.unit) || "unit";

  useEffect(() => {
    let active = true;
    getStock(opened.id)
      .then((s) => active && setStock(s))
      .catch((e) => active && setErr(getApiErrorMessage(e, "Couldn’t load the stock.")));
    return () => {
      active = false;
    };
  }, [opened.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;
      if (editing) setEditing(null);
      else if (usage) setUsage(null);
      else if (!(f.qty || f.price || f.shop || f.note) || window.confirm("Discard what you typed?")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy, editing, usage, f]);

  const patch = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));

  /** Runs one change and shows the new stock everywhere. */
  async function run(change: () => Promise<Stock>, message: string): Promise<boolean> {
    setBusy(true);
    setErr("");
    setDone("");
    try {
      const s = await change();
      setStock(s);
      onChanged(s.item);
      setDone(message);
      return true;
    } catch (e) {
      setErr(getApiErrorMessage(e, "Couldn’t save the change."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function chooseMode(m: Mode) {
    setMode(m);
    setEditing(null);
    setErr("");
    setDone("");
    setF(emptyForm(item));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(f.qty);
    if (f.qty === "" || !Number.isFinite(n) || n < 0 || (n === 0 && mode !== "recount"))
      return setErr("Enter a quantity.");
    const amount = `${fmtQty(f.qty)} ${unit}`;

    let ok: boolean;
    if (mode === "refill") {
      if (f.expiry && f.expiry < f.bought) return setErr("The expiry is before the date you bought it.");
      ok = await run(
        () =>
          stockAction(item.id, "refill", {
            qty_bought: f.qty,
            price_paid: f.price === "" ? null : f.price,
            bought_on: f.bought || todayISO(),
            expiry: f.expiry || null,
            shop: f.shop.trim(),
            note: f.note.trim(),
          }),
        `Added ${amount}.`,
      );
    } else if (mode === "recount") {
      ok = await run(() => stockAction(item.id, "recount", { qty: f.qty, note: f.note.trim() }), `Stock set to ${amount}.`);
    } else {
      ok = await run(
        () =>
          stockAction(item.id, mode, {
            qty: f.qty,
            batch: f.batch ? Number(f.batch) : null,
            note: f.note.trim(),
          }),
        mode === "use" ? `Took out ${amount}.` : `Threw away ${amount}.`,
      );
    }
    if (ok) setF(emptyForm(item));
  }

  /** Opens the throw-away form filled in for one expired refill. */
  function discard(b: StockBatch) {
    chooseMode("waste");
    patch({ qty: plain(b.qty_left), batch: String(b.id), note: "Expired" });
  }

  const batches = stock?.batches ?? [];
  const open = batches
    .filter((b) => Number(b.qty_left) > 0)
    .sort((a, b) => (a.expiry ?? "9999").localeCompare(b.expiry ?? "9999") || a.bought_on.localeCompare(b.bought_on));
  const empty = batches.filter((b) => Number(b.qty_left) === 0);
  const prices = batches.filter((b) => b.rate !== null).slice(0, 8);
  const topRate = Math.max(...prices.map((b) => Number(b.rate)), 0.01);
  const newRate = Number(f.price) > 0 && Number(f.qty) > 0 ? Number(f.price) / Number(f.qty) : null;
  const m = MODES.find((x) => x.key === mode)!;

  const batchRow = (b: StockBatch) =>
    editing?.id === b.id ? (
      <li key={b.id} className="py-2">
        <BatchEditor
          batch={editing}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={async (body) => {
            const ok = await run(async () => {
              await updateBatch(b.id, body);
              return getStock(item.id);
            }, "Refill corrected.");
            if (ok) setEditing(null);
          }}
        />
      </li>
    ) : (
      <li key={b.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-sm">
        <span className="w-32 font-medium tabular-nums text-slate-900">
          {fmtQty(b.qty_left)} <span className="font-normal text-slate-500">of {fmtQty(b.qty_bought)} {unit}</span>
        </span>
        <span className="w-36">
          <ExpiryText date={b.expiry} />
        </span>
        <span className="min-w-0 basis-full text-xs text-slate-600 sm:flex-1 sm:basis-0">
          {[
            `Bought ${fmtDate(b.bought_on)}`,
            b.rate === null ? "price not known" : `${money(b.price_paid)} (${money(b.rate)} / ${per})`,
            b.shop,
            b.note,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {canEdit && (
          <span className="flex gap-2 text-xs">
            {expiryInfo(b.expiry)?.level === "expired" && Number(b.qty_left) > 0 && (
              <button type="button" className="text-rose-700 underline" onClick={() => discard(b)}>
                Throw away
              </button>
            )}
            <button type="button" className="text-slate-700 underline" disabled={busy} onClick={() => setEditing(b)}>
              Correct
            </button>
            <button
              type="button"
              className="text-rose-700 underline"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("Remove this refill? Use this only if it was added by mistake.")) return;
                run(async () => {
                  await deleteBatch(b.id);
                  return getStock(item.id);
                }, "Refill removed.");
              }}
            >
              Remove
            </button>
          </span>
        )}
      </li>
    );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Stock of ${item.name}`}
        className="my-2 w-full max-w-3xl rounded-lg bg-white p-4 shadow-xl sm:my-6 sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{item.name}</h2>
            <p className="text-sm text-slate-600">
              {[item.code, item.variant, item.brand, item.location_name].filter(Boolean).join(" · ")}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className={ghost}>
            Close
          </button>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded bg-slate-50 p-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-600">In stock</dt>
            <dd className="text-lg font-semibold tabular-nums text-slate-900">
              {fmtQty(item.qty_have)} {unit}
            </dd>
            {Number(item.gap) > 0 && (
              <dd className="text-xs font-medium text-amber-800">
                Low: keep at least {fmtQty(item.qty_needed)} {unit}
              </dd>
            )}
          </div>
          <div>
            <dt className="text-xs text-slate-600">Next expiry</dt>
            <dd>{item.next_expiry ? <ExpiryText date={item.next_expiry} /> : "None"}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-600">Worth</dt>
            <dd className="tabular-nums text-slate-900">{money(item.cost)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-600">Last price</dt>
            <dd className="tabular-nums text-slate-900">{item.rate === null ? "—" : `${money(item.rate)} / ${per}`}</dd>
          </div>
        </dl>

        <div className="mt-3 rounded border border-slate-200 p-3 text-sm text-slate-700">
          {usage ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await run(async () => {
                  await updateItem(item.id, cleanUsage(usage));
                  return getStock(item.id);
                }, "Usual use saved.");
                if (ok) setUsage(null);
              }}
            >
              <span>Usual use:</span>
              <UsageFields value={usage} unit={item.unit} onChange={setUsage} />
              <button type="submit" disabled={busy} className={primary}>
                Save
              </button>
              <button type="button" disabled={busy} onClick={() => setUsage(null)} className={ghost}>
                Cancel
              </button>
              <span className="basis-full text-xs text-slate-600">Leave the quantity blank to turn this off.</span>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {use ? (
                <>
                  <span>
                    Usual use <strong className="font-semibold text-slate-900">{usageText(item)}</strong>
                  </span>
                  <span>
                    {use.runsOut ? (
                      <>
                        Runs out about <strong className="font-semibold text-slate-900">{fmtDate(use.runsOut)}</strong>
                      </>
                    ) : (
                      "Nothing left"
                    )}
                  </span>
                </>
              ) : (
                <span>Usual use is not set, so there is no run-out date.</span>
              )}
              {canEdit && (
                <button
                  type="button"
                  className="text-slate-700 underline"
                  onClick={() =>
                    setUsage({ use_qty: item.use_qty === null ? null : plain(item.use_qty), use_every_days: item.use_every_days })
                  }
                >
                  {use ? "Change" : "Set usual use"}
                </button>
              )}
              {use && use.periods > 0 && (
                <span className="basis-full rounded bg-amber-50 px-2 py-1 text-amber-900">
                  About {fmtQty(use.used)} {unit} used since {fmtDate(item.use_since)}, so about {fmtQty(use.left)} {unit} left.{" "}
                  {canEdit ? (
                    <button type="button" className="font-semibold underline" onClick={onReviewUse}>
                      Confirm
                    </button>
                  ) : (
                    "Not confirmed yet."
                  )}
                </span>
              )}
            </div>
          )}
        </div>

        {canEdit && (
          <form onSubmit={submit} className="mt-3 rounded border border-slate-200 p-3">
            <div role="group" aria-label="What happened" className="grid grid-cols-2 overflow-hidden rounded border border-slate-300 sm:inline-grid sm:grid-cols-4">
              {MODES.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  aria-pressed={mode === x.key}
                  onClick={() => chooseMode(x.key)}
                  className={`px-3 py-1.5 text-sm ${mode === x.key ? "bg-slate-800 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
                >
                  {x.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-600">{m.hint}</p>

            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Labelled label={mode === "recount" ? `Left now (${unit})` : `Quantity (${unit})`}>
                <input
                  key={mode}
                  autoFocus
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  className={input}
                  value={f.qty}
                  onChange={(e) => patch({ qty: e.target.value })}
                />
              </Labelled>
              {mode === "refill" && (
                <>
                  <Labelled label="Total paid (₹)">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      className={input}
                      value={f.price}
                      onChange={(e) => patch({ price: e.target.value })}
                    />
                  </Labelled>
                  <Labelled label="Bought on">
                    <input
                      type="date"
                      className={input}
                      value={f.bought}
                      onChange={(e) => {
                        const bought = e.target.value;
                        const auto =
                          bought && item.shelf_life_days !== null ? { expiry: addDays(bought, item.shelf_life_days) } : {};
                        patch({ bought, ...auto });
                      }}
                    />
                  </Labelled>
                  <Labelled label="Expiry">
                    <input type="date" className={input} value={f.expiry} onChange={(e) => patch({ expiry: e.target.value })} />
                  </Labelled>
                  <div className="col-span-2">
                    <Labelled label="Shop">
                      <input className={input} maxLength={100} value={f.shop} onChange={(e) => patch({ shop: e.target.value })} />
                    </Labelled>
                  </div>
                </>
              )}
              {(mode === "use" || mode === "waste") && open.length > 1 && (
                <div className="col-span-2 sm:col-span-1">
                  <Labelled label="From">
                    <select className={input} value={f.batch} onChange={(e) => patch({ batch: e.target.value })}>
                      <option value="">Earliest expiry first</option>
                      {open.map((b) => (
                        <option key={b.id} value={b.id}>
                          {fmtQty(b.qty_left)} {unit}, {b.expiry ? `expires ${fmtDate(b.expiry)}` : "no expiry"}
                        </option>
                      ))}
                    </select>
                  </Labelled>
                </div>
              )}
              <div className="col-span-2">
                <Labelled label="Note">
                  <input className={input} maxLength={255} value={f.note} onChange={(e) => patch({ note: e.target.value })} />
                </Labelled>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy || !stock} className={primary}>
                {busy ? "Saving…" : m.submit}
              </button>
              {mode === "refill" && newRate !== null && (
                <span className="text-sm text-slate-700">
                  {money(newRate)} / {per}
                  {item.rate !== null && Number(item.rate) > 0 && Math.abs(newRate / Number(item.rate) - 1) >= 0.005 && (
                    <span className={newRate > Number(item.rate) ? "text-amber-800" : "text-emerald-800"}>
                      {" "}
                      ({Math.abs((newRate / Number(item.rate) - 1) * 100).toFixed(0)}%{" "}
                      {newRate > Number(item.rate) ? "more" : "less"} than last time)
                    </span>
                  )}
                </span>
              )}
              {done && (
                <span role="status" className="text-sm text-emerald-800">
                  {done}
                </span>
              )}
            </div>
          </form>
        )}

        {err && (
          <p role="alert" className="mt-3 rounded bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {err}
          </p>
        )}

        {!stock && !err && <p className="mt-4 text-sm text-slate-600">Loading…</p>}

        {stock && (
          <>
            <h3 className="mt-4 text-sm font-semibold text-slate-900">In stock, use from the top</h3>
            {open.length === 0 ? (
              <p className="py-1.5 text-sm text-slate-600">Nothing left.</p>
            ) : (
              <ul className="divide-y divide-slate-100">{open.map(batchRow)}</ul>
            )}
            {empty.length > 0 && (
              <>
                <button type="button" className="mt-1 text-xs text-slate-700 underline" onClick={() => setShowEmpty((x) => !x)}>
                  {showEmpty ? "Hide" : "Show"} {empty.length} finished refill{empty.length === 1 ? "" : "s"}
                </button>
                {showEmpty && <ul className="divide-y divide-slate-100">{empty.map(batchRow)}</ul>}
              </>
            )}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <section>
                <h3 className="text-sm font-semibold text-slate-900">Price per {per}</h3>
                {prices.length === 0 ? (
                  <p className="text-sm text-slate-600">No prices yet.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {prices.map((b) => (
                      <li key={b.id} className="text-xs" title={b.shop || undefined}>
                        <span className="flex justify-between gap-2 text-slate-700">
                          <span className="truncate">
                            {fmtDate(b.bought_on)}
                            {b.shop && ` · ${b.shop}`}
                          </span>
                          <span className="tabular-nums text-slate-900">{money(b.rate)}</span>
                        </span>
                        <span aria-hidden="true" className="mt-0.5 block h-1.5">
                          <span
                            className="block h-full rounded-r bg-blue-600"
                            style={{ width: `${(Number(b.rate) / topRate) * 100}%` }}
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section>
                <h3 className="text-sm font-semibold text-slate-900">History</h3>
                <ul className="mt-1 max-h-48 overflow-y-auto text-xs text-slate-700">
                  {stock.moves.map((x) => (
                    <li key={x.id} className="flex justify-between gap-2 border-b border-slate-100 py-1">
                      <span className="min-w-0">
                        {fmtDate(x.created_at)} · {MOVE_LABEL[x.kind] ?? x.kind}
                        {x.by && ` · ${x.by}`}
                        {x.note && <span className="text-slate-500"> · {x.note}</span>}
                      </span>
                      <span className="shrink-0 tabular-nums text-slate-900">
                        {Number(x.qty) > 0 ? "+" : "−"}
                        {fmtQty(Math.abs(Number(x.qty)))} {unit}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function BatchEditor({
  batch,
  busy,
  onSave,
  onCancel,
}: {
  batch: StockBatch;
  busy: boolean;
  onSave: (body: Partial<StockBatch>) => void;
  onCancel: () => void;
}) {
  const [b, setB] = useState({
    qty: plain(batch.qty_bought),
    price: plain(batch.price_paid),
    bought: batch.bought_on,
    expiry: batch.expiry ?? "",
    shop: batch.shop,
  });
  return (
    <form
      className="grid grid-cols-2 items-end gap-2 rounded bg-slate-50 p-2 sm:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        // Untouched numbers are left out, so rounding never changes them
        onSave({
          ...(b.qty !== plain(batch.qty_bought) && { qty_bought: b.qty }),
          ...(b.price !== plain(batch.price_paid) && { price_paid: b.price === "" ? null : b.price }),
          bought_on: b.bought,
          expiry: b.expiry || null,
          shop: b.shop.trim(),
        });
      }}
    >
      <Labelled label="Quantity bought">
        <input required type="number" min={0} step="any" className={input} value={b.qty} onChange={(e) => setB({ ...b, qty: e.target.value })} />
      </Labelled>
      <Labelled label="Total paid (₹)">
        <input type="number" min={0} step="0.01" className={input} value={b.price} onChange={(e) => setB({ ...b, price: e.target.value })} />
      </Labelled>
      <Labelled label="Bought on">
        <input required type="date" className={input} value={b.bought} onChange={(e) => setB({ ...b, bought: e.target.value })} />
      </Labelled>
      <Labelled label="Expiry">
        <input type="date" className={input} value={b.expiry} onChange={(e) => setB({ ...b, expiry: e.target.value })} />
      </Labelled>
      <Labelled label="Shop">
        <input maxLength={100} className={input} value={b.shop} onChange={(e) => setB({ ...b, shop: e.target.value })} />
      </Labelled>
      <div className="col-span-full flex gap-2">
        <button type="submit" disabled={busy} className={primary}>
          Save
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={ghost}>
          Cancel
        </button>
      </div>
    </form>
  );
}
