"use client";

/* app/inventory/ItemList.tsx
 * The inventory rows: a compact table on wide screens, cards on small ones.
 * Rows are memoised, so ticking or editing one does not redraw the others. */
import { memo } from "react";
import {
  ACTIONS,
  CONDITIONS,
  STATUSES,
  fmtDate,
  fmtDay,
  fmtQty,
  labelOf,
  money,
  unitShort,
  unitText,
  type Condition,
  type Item,
} from "./inventoryApi";
import { colorName } from "./ColorField";
import { expiryInfo, round3, usageInfo, usageText, type Sort, type SortKey } from "./itemView";

/** Must be stable (useCallback / useMemo) for the row memo to work. */
export interface RowActions {
  toggle: (id: number) => void;
  edit: (item: Item) => void;
  remove: (item: Item) => void;
  setCondition: (item: Item, c: Condition) => void;
  editCustodians: (item: Item) => void;
  openStock: (item: Item) => void;
}

interface Props {
  items: Item[];
  selected: Set<number>;
  canEdit: boolean;
  wide: boolean;
  sort: Sort;
  totalCost: number;
  onSort: (key: SortKey) => void;
  onToggleAll: () => void;
  actions: RowActions;
}

const conditionStyle: Record<string, string> = {
  "": "border-slate-300 bg-white text-slate-600",
  GOOD: "border-emerald-300 bg-emerald-50 text-emerald-900",
  FAIR: "border-amber-300 bg-amber-50 text-amber-900",
  POOR: "border-orange-300 bg-orange-50 text-orange-900",
  BROKEN: "border-rose-300 bg-rose-50 text-rose-900",
};

// ── Cells, shared by the table and the cards ────────────────────────────
const Dash = () => <span className="text-slate-500">—</span>;

const details = (i: Item) => [i.variant, i.brand].filter(Boolean).join(" · ");

function Name({ item, canEdit, onEdit }: { item: Item; canEdit: boolean; onEdit: (i: Item) => void }) {
  if (!canEdit) return <span className="font-medium text-slate-900">{item.name}</span>;
  return (
    <button
      type="button"
      className="text-left font-medium text-slate-900 hover:underline"
      title={item.remarks || "Edit item"}
      onClick={() => onEdit(item)}
    >
      {item.name}
    </button>
  );
}

function ColorCell({ hex }: { hex: string }) {
  if (!hex) return <Dash />;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap align-middle">
      <span
        className="inline-block h-4 w-4 shrink-0 rounded border border-slate-300"
        style={{ backgroundColor: hex }}
        aria-hidden="true"
      />
      <span className="text-xs text-slate-600">{colorName(hex) || hex}</span>
    </span>
  );
}

function CategoryCell({ item }: { item: Item }) {
  if (!item.category_name) return <span className="text-slate-500">Uncategorised</span>;
  return (
    <>
      {item.category_name}
      {item.subcategory_name && <span className="text-xs text-slate-500"> › {item.subcategory_name}</span>}
    </>
  );
}

function Custodians({ item, canEdit, onEdit }: { item: Item; canEdit: boolean; onEdit: (i: Item) => void }) {
  const names = item.custodian_details.map((c) => c.name).join(", ");
  if (!canEdit) return <>{names || <span className="text-slate-500">Unassigned</span>}</>;
  return (
    <button
      type="button"
      className={`text-left underline decoration-slate-300 underline-offset-2 hover:decoration-slate-700 ${
        names ? "" : "text-slate-500"
      }`}
      aria-label={`Change custodians of ${item.name}: ${names || "unassigned"}`}
      onClick={() => onEdit(item)}
    >
      {names || "Unassigned"}
    </button>
  );
}

function ConditionCell({
  item,
  canEdit,
  onChange,
}: {
  item: Item;
  canEdit: boolean;
  onChange: (i: Item, c: Condition) => void;
}) {
  if (item.is_consumable && !item.condition) return <Dash />;
  const look = `rounded border px-1 py-0.5 text-xs ${conditionStyle[item.condition]}`;
  if (!canEdit)
    return (
      <span className={`inline-block whitespace-nowrap ${look}`}>
        {item.condition ? labelOf(CONDITIONS, item.condition) : "Not rated"}
      </span>
    );
  return (
    <select
      aria-label={`Condition of ${item.name}`}
      value={item.condition}
      onChange={(e) => onChange(item, e.target.value as Condition)}
      className={`${look} focus:outline-none focus:ring-2 focus:ring-slate-300`}
    >
      <option value="">Not rated</option>
      {CONDITIONS.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

/** "2 / 4 kg". The unit always shows ("nos" for count). For a consumable it
 * opens the stock dialog. */
function Quantity({ item, onStock }: { item: Item; onStock: (i: Item) => void }) {
  const unit = unitText(item.unit);
  const use = usageInfo(item);
  const due = !!use && use.periods > 0; // show the estimate until it is confirmed
  const gap = due ? round3(Math.max(Number(item.qty_needed) - use.left, 0)) : Number(item.gap);
  const amount = (
    <>
      {due ? <span className="font-semibold text-amber-800">≈{fmtQty(use.left)}</span> : fmtQty(item.qty_have)} / {fmtQty(item.qty_needed)} <span className="text-slate-500">{unit}</span>
      {gap > 0 && (
        <span className="text-xs font-semibold text-amber-800" title={`Short by ${fmtQty(gap)} ${unit}`}>
          <span className="sr-only"> short by</span> ▼{fmtQty(gap)}
        </span>
      )}
    </>
  );
  if (!item.is_consumable) return amount;
  return (
    <>
      <button
        type="button"
        className="rounded border border-slate-300 bg-white px-1.5 text-left hover:border-slate-500 hover:bg-slate-50"
        title={due ? `Estimate after usual use. Last confirmed: ${fmtQty(item.qty_have)} ${unit}` : "Refill, recount, use"}
        aria-label={`Stock of ${item.name}: ${fmtQty(item.qty_have)} ${unit}`}
        onClick={() => onStock(item)}
      >
        {amount}
      </button>
      {use?.runsOut && (
        <span className="text-xs text-slate-600" title={`${usageText(item)}. Runs out about ${fmtDate(use.runsOut)}`}>
          {" "}
          till {fmtDay(use.runsOut)}
        </span>
      )}
    </>
  );
}

const rateText = (i: Item) =>
  `${i.is_consumable ? "last " : ""}${money(i.rate)} / ${unitShort(i.unit) || "unit"}`;

/** Status, with the action to take when there is one. A consumable in use shows
 * its expiry instead. */
function StatusCell({ item }: { item: Item }) {
  const e = item.is_consumable && item.status === "IN_USE" ? expiryInfo(item.next_expiry) : null;
  return (
    <>
      {e ? (
        <span
          title={fmtDate(item.next_expiry)}
          className={
            e.level === "expired"
              ? "font-semibold text-rose-700"
              : e.level === "soon"
                ? "font-semibold text-amber-800"
                : ""
          }
        >
          {e.text}
        </span>
      ) : (
        <span className={item.status === "DISPOSED" ? "text-slate-500" : ""}>
          {item.status === "DISPOSED" ? "Disposed" : labelOf(STATUSES, item.status)}
        </span>
      )}
      {item.action !== "NONE" && (
        <span className="font-medium text-orange-800"> · {labelOf(ACTIONS, item.action)}</span>
      )}
    </>
  );
}

// ── Table ───────────────────────────────────────────────────────────────
interface RowProps {
  item: Item;
  on: boolean;
  canEdit: boolean;
  actions: RowActions;
}

const Row = memo(function Row({ item: i, on, canEdit, actions }: RowProps) {
  const bg = on ? "bg-blue-50" : "bg-white group-hover:bg-slate-50";
  const cell = `border-b border-slate-100 px-2 py-1 ${bg}`;
  return (
    <tr className="group">
      <td className={`${cell} pl-3`}>
        <input
          type="checkbox"
          className="align-middle"
          aria-label={`Select ${i.name}`}
          checked={on}
          onChange={() => actions.toggle(i.id)}
        />
      </td>
      <td className={`${cell} tabular-nums text-slate-500`}>{i.code}</td>
      <td className={`${cell} min-w-[10rem]`}>
        <Name item={i} canEdit={canEdit} onEdit={actions.edit} />
        {details(i) && <span className="text-xs text-slate-500"> {details(i)}</span>}
      </td>
      <td className={cell}>
        <ColorCell hex={i.color} />
      </td>
      <td className={cell}>
        <CategoryCell item={i} />
      </td>
      <td className={cell}>{i.location_name || <Dash />}</td>
      <td className={cell}>
        <Custodians item={i} canEdit={canEdit} onEdit={actions.editCustodians} />
      </td>
      <td className={cell}>
        <ConditionCell item={i} canEdit={canEdit} onChange={actions.setCondition} />
      </td>
      <td className={`${cell} whitespace-nowrap tabular-nums`}>
        <Quantity item={i} onStock={actions.openStock} />
      </td>
      <td className={`${cell} whitespace-nowrap tabular-nums`} title={i.rate === null ? undefined : rateText(i)}>
        {i.rate === null ? <Dash /> : money(i.cost)}
        {i.rate !== null && !i.is_consumable && Number(i.qty_have) !== 1 && (
          <span className="text-xs text-slate-500"> at {rateText(i)}</span>
        )}
      </td>
      <td className={cell}>
        <StatusCell item={i} />
      </td>
      {canEdit && (
        <td className={`${cell} sticky right-0 whitespace-nowrap text-right text-xs`}>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-slate-700 underline hover:bg-slate-200"
            aria-label={`Edit ${i.name}`}
            onClick={() => actions.edit(i)}
          >
            Edit
          </button>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-rose-700 underline hover:bg-rose-100"
            aria-label={`Delete ${i.name}`}
            onClick={() => actions.remove(i)}
          >
            Delete
          </button>
        </td>
      )}
    </tr>
  );
});

const headCell = "sticky top-0 z-10 border-b border-slate-200 bg-slate-100 px-2 py-1.5 font-medium whitespace-nowrap";

function SortHeader({
  label,
  title,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  title?: string;
  sortKey: SortKey;
  sort: Sort;
  onSort: (k: SortKey) => void;
}) {
  const on = sort?.key === sortKey;
  return (
    <th className={headCell} aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" title={title} className="hover:text-slate-900" onClick={() => onSort(sortKey)}>
        {label}
        <span aria-hidden="true" className={on ? "text-slate-900" : "text-slate-400"}>
          {on ? (sort.desc ? " ↓" : " ↑") : " ↕"}
        </span>
      </button>
    </th>
  );
}

// ── Card ────────────────────────────────────────────────────────────────
function CardField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="break-words text-slate-900">{children}</dd>
    </div>
  );
}

const Card = memo(function Card({ item: i, on, canEdit, actions }: RowProps) {
  return (
    <li className={`rounded border p-3 text-sm ${on ? "border-blue-400 bg-blue-50" : "border-slate-200 bg-white"}`}>
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          aria-label={`Select ${i.name}`}
          checked={on}
          onChange={() => actions.toggle(i.id)}
        />
        <div className="min-w-0 flex-1 break-words">
          <Name item={i} canEdit={canEdit} onEdit={actions.edit} />
          <div className="text-xs text-slate-500">{[i.code, details(i)].filter(Boolean).join(" · ")}</div>
        </div>
        <ConditionCell item={i} canEdit={canEdit} onChange={actions.setCondition} />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
        <CardField label="Have / need">
          <Quantity item={i} onStock={actions.openStock} />
        </CardField>
        <CardField label="Category">
          <CategoryCell item={i} />
        </CardField>
        <CardField label="Custodians">
          <Custodians item={i} canEdit={canEdit} onEdit={actions.editCustodians} />
        </CardField>
        <CardField label="Location">{i.location_name || <Dash />}</CardField>
        <CardField label="Color">
          <ColorCell hex={i.color} />
        </CardField>
        <CardField label="Cost">
          {i.rate === null ? (
            <Dash />
          ) : (
            <>
              {money(i.cost)}
              <div className="text-xs text-slate-500">{rateText(i)}</div>
            </>
          )}
        </CardField>
        <CardField label="Status">
          <StatusCell item={i} />
        </CardField>
        {canEdit && (
          <div className="flex items-end justify-end gap-1">
            <button
              type="button"
              className="rounded px-2.5 py-1.5 text-rose-700 hover:bg-rose-50"
              aria-label={`Delete ${i.name}`}
              onClick={() => actions.remove(i)}
            >
              Delete
            </button>
            <button
              type="button"
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-700 hover:bg-slate-50"
              aria-label={`Edit ${i.name}`}
              onClick={() => actions.edit(i)}
            >
              Edit
            </button>
          </div>
        )}
      </dl>
    </li>
  );
});

// ── List ────────────────────────────────────────────────────────────────
function ItemList({ items, selected, canEdit, wide, sort, totalCost, onSort, onToggleAll, actions }: Props) {
  const all = items.length > 0 && items.every((i) => selected.has(i.id));
  const some = !all && items.some((i) => selected.has(i.id));
  const selectAll = (
    <input
      type="checkbox"
      className="align-middle"
      aria-label="Select all shown"
      checked={all}
      ref={(el) => {
        if (el) el.indeterminate = some;
      }}
      onChange={onToggleAll}
    />
  );

  if (!wide)
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            {selectAll} Select all {items.length} shown
          </label>
          {totalCost > 0 && <span className="font-medium text-slate-900">Total {money(totalCost)}</span>}
        </div>
        <ul className="grid gap-2 md:grid-cols-2">
          {items.map((i) => (
            <Card key={i.id} item={i} on={selected.has(i.id)} canEdit={canEdit} actions={actions} />
          ))}
        </ul>
      </div>
    );

  const sortable = { sort, onSort };
  return (
    <table className="w-full border-separate border-spacing-0 text-left text-sm">
      <thead className="text-xs text-slate-700">
        <tr>
          <th className={`${headCell} w-8 pl-3`}>{selectAll}</th>
          <SortHeader label="Code" sortKey="code" {...sortable} />
          <SortHeader label="Item" sortKey="name" {...sortable} />
          <th className={headCell}>Color</th>
          <SortHeader label="Category" sortKey="category" {...sortable} />
          <SortHeader label="Location" sortKey="location" {...sortable} />
          <th className={headCell}>Custodians</th>
          <SortHeader label="Condition" sortKey="condition" {...sortable} />
          <SortHeader label="Have / need" sortKey="qty" {...sortable} />
          <SortHeader label="Cost" sortKey="cost" {...sortable} />
          <SortHeader label="Status" title="Sort by expiry" sortKey="expiry" {...sortable} />
          {canEdit && (
            <th className={`${headCell} right-0 z-20`}>
              <span className="sr-only">Edit or delete</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <Row key={i.id} item={i} on={selected.has(i.id)} canEdit={canEdit} actions={actions} />
        ))}
      </tbody>
    </table>
  );
}

export default memo(ItemList);
