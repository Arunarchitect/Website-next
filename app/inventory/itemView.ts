/* app/inventory/itemView.ts
 * Pure helpers for the inventory screen: sorting, filtering, chart counts and
 * the default project. No React in here. */
import { CONDITIONS, addDays, fmtDate, fmtQty, labelOf, todayISO, unitText, type Item, type Project } from "./inventoryApi";

export type SortKey = "name" | "code" | "category" | "location" | "condition" | "qty" | "cost" | "expiry";
export type Sort = { key: SortKey; desc: boolean } | null; // null = order from the server

export const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Item" },
  { key: "code", label: "Code" },
  { key: "category", label: "Category" },
  { key: "location", label: "Location" },
  { key: "condition", label: "Condition" },
  { key: "qty", label: "Quantity" },
  { key: "cost", label: "Cost" },
  { key: "expiry", label: "Expiry" },
];

const CONDITION_ORDER: string[] = CONDITIONS.map((c) => c.value); // Good … Broken

/** Value to sort by. null = nothing set; those rows always go last. */
function sortValue(i: Item, key: SortKey): string | number | null {
  switch (key) {
    case "name":
      return i.name;
    case "code":
      return i.code;
    case "category":
      return i.category_name ? `${i.category_name} ${i.subcategory_name}` : null;
    case "location":
      return i.location_name || null;
    case "condition":
      return i.condition ? CONDITION_ORDER.indexOf(i.condition) : null;
    case "qty":
      return Number(i.qty_have);
    case "cost":
      return i.cost === null ? null : Number(i.cost);
    case "expiry":
      return i.next_expiry;
  }
}

export function sortItems(list: Item[], sort: Sort): Item[] {
  if (!sort) return list;
  const dir = sort.desc ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = sortValue(a, sort.key);
    const y = sortValue(b, sort.key);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return typeof x === "number" && typeof y === "number"
      ? (x - y) * dir
      : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" }) * dir;
  });
}

const itemCount = (p: Project) => p.item_count ?? 0;

/** Project with the most items. Ties keep the order from the server. */
export const fullestProject = (list: Project[]): Project | undefined =>
  list.reduce<Project | undefined>(
    (best, p) => (!best || itemCount(p) > itemCount(best) ? p : best),
    undefined,
  );

/** Organisation with the most items in total, then its fullest project. */
export function defaultProject(list: Project[]): Project | undefined {
  const totals = new Map<number, number>();
  list.forEach((p) =>
    totals.set(p.organisation_id, (totals.get(p.organisation_id) ?? 0) + itemCount(p)),
  );
  let org: number | undefined;
  totals.forEach((n, id) => {
    if (org === undefined || n > (totals.get(org) ?? 0)) org = id;
  });
  return fullestProject(list.filter((p) => p.organisation_id === org));
}

export type Tab = "all" | "consumables" | "expiring" | "unrated" | "attention" | "lacking";

const SOON_DAYS = 7;

export interface Expiry {
  days: number; // from today; negative = already expired
  level: "expired" | "soon" | "ok";
  text: string;
}

export function expiryInfo(date: string | null | undefined): Expiry | null {
  if (!date) return null;
  const days = Math.round((Date.parse(date) - Date.parse(todayISO())) / 86_400_000);
  if (days < 0) return { days, level: "expired", text: `Expired ${days === -1 ? "yesterday" : `${-days} days ago`}` };
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : days <= 30 ? `in ${days} days` : fmtDate(date);
  return { days, level: days <= SOON_DAYS ? "soon" : "ok", text: `Expires ${when}` };
}

/** Expired, or expiring within a week. */
export const isExpiring = (i: Item) => {
  const e = expiryInfo(i.next_expiry);
  return e !== null && e.level !== "ok";
};

// ── Usual use ───────────────────────────────────────────────────────────
export const USE_PERIODS = [
  { days: 1, label: "day" },
  { days: 2, label: "2 days" },
  { days: 3, label: "3 days" },
  { days: 7, label: "week" },
  { days: 15, label: "15 days" },
  { days: 30, label: "month (30 days)" },
];

export const round3 = (n: number) => Math.round(n * 1000) / 1000;

type UseFields = Pick<Item, "is_consumable" | "qty_have" | "use_qty" | "use_every_days" | "use_since">;

export interface Usage {
  periods: number; // full periods waiting to be confirmed; 0 = nothing due
  upto: string; // last day of those periods
  used: number; // usual amount for them, never more than the stock
  left: number; // estimated stock after that
  runsOut: string | null; // estimated day the stock reaches zero; null = none left
}

/** Null when the item has no usual use. Nothing here is saved: the stock only
 * changes when someone confirms. */
export function usageInfo(i: UseFields): Usage | null {
  if (!i.is_consumable || !i.use_qty || !i.use_every_days || !i.use_since) return null;
  const have = Number(i.qty_have);
  const qty = Number(i.use_qty);
  const passed = Math.round((Date.parse(todayISO()) - Date.parse(i.use_since)) / 86_400_000);
  const periods = have > 0 ? Math.max(0, Math.floor(passed / i.use_every_days)) : 0;
  const used = round3(Math.min(have, periods * qty));
  return {
    periods,
    upto: addDays(i.use_since, periods * i.use_every_days),
    used,
    left: round3(have - used),
    runsOut: have > 0 ? addDays(i.use_since, lastsDays(have, qty, i.use_every_days)) : null,
  };
}

/** Whole days that a quantity lasts. */
export const lastsDays = (have: number, qty: number, every: number) =>
  Math.min(36500, Math.floor((have * every) / qty + 1e-6));

/** "0.5 kg every 3 days" */
export function usageText(i: Pick<Item, "use_qty" | "use_every_days" | "unit">): string {
  if (!i.use_qty || !i.use_every_days) return "";
  const p = USE_PERIODS.find((x) => x.days === i.use_every_days);
  return `${fmtQty(i.use_qty)} ${unitText(i.unit)} every ${p?.label ?? `${i.use_every_days} days`}`;
}

export const isUseDue = (i: Item) => i.status !== "DISPOSED" && (usageInfo(i)?.periods ?? 0) > 0;

/** Consumables have no condition, so they are never "not rated". */
export const isUnrated = (i: Item) => i.condition === "" && !i.is_consumable;

export const needsAction = (i: Item) =>
  i.condition === "POOR" || i.condition === "BROKEN" || i.action !== "NONE";

export interface Filters {
  tab: Tab;
  search: string;
  category: string; // "" = all, "none" = uncategorised, else id
  subcategory: string;
  custodian: string; // "" = all, "none" = unassigned, else id
  condition: string; // "" = all, "none" = not rated, else GOOD…
  location: string; // "" = all, "none" = not set, else id
}

export const NO_FILTERS: Omit<Filters, "tab"> = {
  search: "",
  category: "",
  subcategory: "",
  custodian: "",
  condition: "",
  location: "",
};

export type Facet = "category" | "subcategory" | "custodian" | "condition";

const matchId = (wanted: string, id: number | null) =>
  !wanted || (wanted === "none" ? id === null : id === Number(wanted));

/** True when the item passes every filter. Filters in `skip` are ignored, so a
 * chart can keep showing its other bars while one of them is selected. */
export function passes(i: Item, f: Filters, skip: Facet[] = []): boolean {
  if (f.tab === "consumables" && !i.is_consumable) return false;
  if (f.tab === "expiring" && !isExpiring(i)) return false;
  if (f.tab === "unrated" && !isUnrated(i)) return false;
  if (f.tab === "attention" && !needsAction(i)) return false;
  if (f.tab === "lacking" && !(Number(i.gap) > 0)) return false;
  if (!matchId(f.location, i.location)) return false;
  if (!skip.includes("category") && !matchId(f.category, i.category)) return false;
  if (!skip.includes("subcategory") && !matchId(f.subcategory, i.subcategory)) return false;
  if (!skip.includes("condition") && f.condition) {
    if (f.condition === "none" ? !isUnrated(i) : i.condition !== f.condition) return false;
  }
  if (!skip.includes("custodian") && f.custodian) {
    if (f.custodian === "none" ? i.custodians.length > 0 : !i.custodians.includes(Number(f.custodian)))
      return false;
  }
  const q = f.search.trim().toLowerCase();
  if (!q) return true;
  return [
    i.name,
    i.code,
    i.variant,
    i.brand,
    i.remarks,
    i.category_name,
    i.subcategory_name,
    i.location_name,
    ...i.custodian_details.map((c) => c.name),
  ].some((s) => (s ?? "").toLowerCase().includes(q));
}

export type Metric = "items" | "cost";

export interface Bar {
  key: string; // the filter value this bar sets
  label: string;
  items: number;
  cost: number;
}

/** Groups items into bars. An item may belong to several groups (shared things). */
function group(list: Item[], groupsOf: (i: Item) => { key: string; label: string }[]): Bar[] {
  const bars = new Map<string, Bar>();
  list.forEach((i) =>
    groupsOf(i).forEach(({ key, label }) => {
      const bar = bars.get(key) ?? { key, label, items: 0, cost: 0 };
      bar.items += 1;
      bar.cost += Number(i.cost ?? 0);
      bars.set(key, bar);
    }),
  );
  return [...bars.values()];
}

/** Biggest first; the "not set" bar always comes last. */
const ranked = (bars: Bar[], metric: Metric) =>
  bars.sort(
    (a, b) =>
      Number(a.key === "none") - Number(b.key === "none") ||
      b[metric] - a[metric] ||
      b.items - a.items ||
      a.label.localeCompare(b.label),
  );

export function chartBars(pool: Item[], f: Filters, metric: Metric) {
  const inCategoryScope = pool.filter((i) => passes(i, f, ["category", "subcategory"]));
  return {
    category: ranked(
      group(inCategoryScope, (i) => [
        i.category === null
          ? { key: "none", label: "Uncategorised" }
          : { key: String(i.category), label: i.category_name },
      ]),
      metric,
    ),
    subcategory: ranked(
      group(
        inCategoryScope.filter((i) => f.category && f.category !== "none" && matchId(f.category, i.category)),
        (i) =>
          i.subcategory === null
            ? [{ key: "none", label: "No subcategory" }]
            : [{ key: String(i.subcategory), label: i.subcategory_name }],
      ),
      metric,
    ),
    custodian: ranked(
      group(
        pool.filter((i) => passes(i, f, ["custodian"])),
        (i) =>
          i.custodian_details.length
            ? i.custodian_details.map((c) => ({ key: String(c.id), label: c.name }))
            : [{ key: "none", label: "Unassigned" }],
      ),
      metric,
    ),
    // Good … Broken is a scale, so it keeps its own order
    condition: group(
      pool.filter((i) => passes(i, f, ["condition"])),
      (i) =>
        i.condition
          ? [{ key: i.condition, label: labelOf(CONDITIONS, i.condition) }]
          : isUnrated(i)
            ? [{ key: "none", label: "Not rated" }]
            : [],
    ).sort((a, b) => conditionRank(a.key) - conditionRank(b.key)),
  };
}

const conditionRank = (key: string) => (key === "none" ? 99 : CONDITION_ORDER.indexOf(key));
