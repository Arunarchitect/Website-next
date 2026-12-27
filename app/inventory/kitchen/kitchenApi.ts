/* app/inventory/kitchen/kitchenApi.ts
 * Dishes: API calls, and the pure logic that decides whether one can be made. */
import { UNITS, apiClient, fmtQty, unitText, type Item, type Unit } from "../inventoryApi";
import { expiryInfo, isExpiring, round3, usageInfo } from "../itemView";

export interface Ingredient {
  id?: number;
  item: number | null; // null = not linked, found by name
  name: string;
  qty: string | null; // for the dish's servings; null = to taste
  unit: Unit;
  optional: boolean;
}

export interface Dish {
  id: number;
  project: number;
  name: string;
  servings: number;
  notes: string;
  last_cooked: string | null;
  ingredients: Ingredient[];
}

export type DishInput = Omit<Dish, "id" | "last_cooked">;

export async function listDishes(project: number): Promise<Dish[]> {
  const data = (await apiClient.get("/inventory/dishes/", { params: { project } })).data;
  return Array.isArray(data) ? data : (data?.results ?? []);
}

export const saveDish = async (d: DishInput, id?: number): Promise<Dish> =>
  id
    ? (await apiClient.patch(`/inventory/dishes/${id}/`, d)).data
    : (await apiClient.post("/inventory/dishes/", d)).data;

export async function deleteDish(id: number): Promise<void> {
  await apiClient.delete(`/inventory/dishes/${id}/`);
}

export const cookDish = async (
  id: number,
  lines: { item: number; qty: number }[],
): Promise<{ dish: Dish; items: Item[] }> => (await apiClient.post(`/inventory/dishes/${id}/cook/`, { lines })).data;

// ── Units ───────────────────────────────────────────────────────────────
// Same groups as UNIT_GROUPS in inventory/dish_serializers.py
const SCALE: Partial<Record<Unit, [string, number]>> = {
  G: ["weight", 1],
  KG: ["weight", 1000],
  ML: ["volume", 1],
  L: ["volume", 1000],
  MM: ["length", 1],
  CM: ["length", 10],
  M: ["length", 1000],
};

/** Factor that turns a quantity in `from` into `to`; null = cannot convert. */
export function factor(from: Unit, to: Unit): number | null {
  if (from === to) return 1;
  const a = SCALE[from];
  const b = SCALE[to];
  return a && b && a[0] === b[0] ? a[1] / b[1] : null;
}

/** Units an ingredient may use when its item is kept in `unit`. */
export const unitsLike = (unit: Unit) => UNITS.filter((u) => factor(u.value, unit) !== null);

/** 1500 g reads better as 1.5 kg, and 0.05 kg as 50 g. */
export function niceQty(qty: number, unit: Unit): string {
  let q = qty;
  let u = unit;
  if ((u === "G" || u === "ML") && q >= 1000) [q, u] = [q / 1000, u === "G" ? "KG" : "L"];
  else if ((u === "KG" || u === "L") && q > 0 && q < 1) [q, u] = [q * 1000, u === "KG" ? "G" : "ML"];
  return `${fmtQty(round3(q))} ${unitText(u)}`;
}

// ── Can it be made? ─────────────────────────────────────────────────────
export const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** What can still be cooked with: not expired, and less the usual use that is
 * due but not confirmed yet. */
export function usable(i: Item): number {
  const left = usageInfo(i)?.left ?? Number(i.qty_have);
  return Math.max(0, round3(left - Number(i.expired_qty)));
}

export const pantryOf = (items: Item[]) => items.filter((i) => i.is_consumable && i.status !== "DISPOSED");

export interface Need {
  ing: Ingredient;
  name: string;
  qty: number | null; // needed for the chosen servings; null = to taste
  have: number; // in the ingredient's unit
  missing: number;
  state: "ok" | "short" | "none" | "unit"; // unit = kept in a unit that cannot be converted
  sources: Item[]; // items it can come from, linked one first
}

export interface DishView {
  dish: Dish;
  needs: Need[];
  missing: Need[]; // required ones that are not enough
  usesSoon: Item[]; // things in stock that expire within a week
}

export function viewDish(dish: Dish, pantry: Item[], servings: number): DishView {
  const scale = servings / dish.servings;
  const needs = dish.ingredients.map((ing): Need => {
    const linked = pantry.find((i) => i.id === ing.item);
    const name = linked?.name ?? ing.name;
    // Two rows called Rice (two brands) count together
    const same = pantry.filter((i) => i.id === linked?.id || normName(i.name) === normName(name));
    const sources = same
      .filter((i) => factor(i.unit, ing.unit) !== null)
      .sort((a, b) => Number(b.id === linked?.id) - Number(a.id === linked?.id));
    const have = round3(sources.reduce((sum, i) => sum + usable(i) * factor(i.unit, ing.unit)!, 0));
    const qty = ing.qty === null ? null : round3(Number(ing.qty) * scale);
    const enough = qty === null ? have > 0 : have >= qty;
    return {
      ing,
      name,
      qty,
      have,
      missing: qty === null ? 0 : Math.max(0, round3(qty - have)),
      state: enough ? "ok" : same.length > 0 && sources.length === 0 ? "unit" : have > 0 ? "short" : "none",
      sources,
    };
  });
  return {
    dish,
    needs,
    missing: needs.filter((n) => n.state !== "ok" && !n.ing.optional),
    usesSoon: [
      ...new Map(
        needs
          .flatMap((n) => n.sources)
          .filter((i) => usable(i) > 0 && isExpiring(i) && expiryInfo(i.next_expiry)?.level === "soon")
          .map((i) => [i.id, i]),
      ).values(),
    ],
  };
}

/** Ready first; then what uses food that expires soon; then fewest missing. */
export const byReadiness = (a: DishView, b: DishView) =>
  a.missing.length - b.missing.length ||
  b.usesSoon.length - a.usesSoon.length ||
  a.dish.name.localeCompare(b.dish.name);

export interface CookLine {
  item: Item;
  qty: number; // in the item's own unit
  usual: boolean; // has a usual use, so cooking is normally already counted
}

/** What cooking would take from each item. */
export function cookLines(v: DishView): CookLine[] {
  const lines: CookLine[] = [];
  v.needs.forEach((n) => {
    let rest = n.qty ?? 0;
    n.sources.forEach((item) => {
      const f = factor(item.unit, n.ing.unit)!;
      const part = Math.min(rest, usable(item) * f);
      const qty = round3(part / f);
      if (qty <= 0) return;
      lines.push({ item, qty, usual: usageInfo(item) !== null });
      rest = round3(rest - part);
    });
  });
  return lines;
}

/** Rounds up to 3 decimals, so buying the suggested amount is always enough. */
export const round3Up = (n: number) => Math.ceil(n * 1000 - 1e-6) / 1000;

export const needText = (n: Need) =>
  n.state === "none" || n.qty === null ? n.name : `${n.name} ${niceQty(n.missing, n.ing.unit)}`;

// ── Shopping list ───────────────────────────────────────────────────────
export interface Want {
  key: string;
  name: string;
  item: Item | null; // null = not in the inventory yet
  qty: number;
  unit: Unit;
}

const fallbackQty = (unit: Unit) => (unit === "G" || unit === "ML" ? 500 : 1);

/** Up to the "keep at least" amount, else about a month of usual use. */
export function wantItem(i: Item): Want {
  const gap = Number(i.qty_needed) - usable(i);
  const month = usageInfo(i) || i.use_qty ? (Number(i.use_qty) * 30) / (i.use_every_days || 30) : 0;
  const qty = gap > 0 ? gap : month > 0 ? month : fallbackQty(i.unit);
  return { key: `i${i.id}`, name: i.name, item: i, qty: round3Up(qty), unit: i.unit };
}

/** What a dish is missing, in the unit its item is kept in. */
export function wantNeed(n: Need): Want {
  const item = n.sources[0] ?? null;
  if (!item) {
    const qty = n.missing > 0 ? n.missing : fallbackQty(n.ing.unit);
    return { key: `n${normName(n.name)}`, name: n.name, item: null, qty: round3Up(qty), unit: n.ing.unit };
  }
  const qty = n.missing > 0 ? n.missing * factor(n.ing.unit, item.unit)! : fallbackQty(item.unit);
  return { key: `i${item.id}`, name: item.name, item, qty: round3Up(qty), unit: item.unit };
}

// ── JSON, for getting dishes from an AI ─────────────────────────────────
const FORMAT = "modelflick-dishes";

export function dishesForAi(pantry: Item[], dishes: Dish[], people: number): string {
  return JSON.stringify(
    {
      format: FORMAT,
      version: 1,
      request: "Suggest 5 dishes I can cook with what is in stock. <<CHANGE THIS AS YOU LIKE>>",
      instructions: [
        `Reply with ONE JSON object only, no other text: {"format": "${FORMAT}", "version": 1, "dishes": [{"name": "...", "servings": ${people}, "notes": "short cooking steps", "ingredients": [{"name": "...", "qty": 200, "unit": "G", "optional": false}]}]}`,
        "Prefer things in 'stock', and use first what expires soonest. Copy their names EXACTLY.",
        "Something that is not in stock may be used if the dish needs it. Give it a plain name.",
        "'qty' is a number for the whole dish (all servings), or null for 'to taste'.",
        "'unit' must be one of 'units'. For something in stock use its own unit or one that converts to it (G and KG, ML and L).",
        "List each ingredient once. Do not suggest a dish in 'alreadySaved'.",
      ],
      units: UNITS.map((u) => u.value),
      stock: pantry
        .filter((i) => usable(i) > 0)
        .map((i) => ({ name: i.name, qty: usable(i), unit: i.unit, expires: i.next_expiry })),
      alreadySaved: dishes.map((d) => d.name),
    },
    null,
    2,
  );
}

export interface ParsedDish {
  input: DishInput;
  errors: string[];
}

/** Reads an AI reply (fences and extra text are fine) and links the
 * ingredients to the inventory by name. Throws when it is not usable at all. */
export function parseDishes(text: string, project: number, pantry: Item[], existing: Dish[]): ParsedDish[] {
  const from = text.search(/[[{]/);
  const to = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (from < 0 || to <= from) throw new Error("No JSON found in what you pasted.");
  let data: unknown;
  try {
    data = JSON.parse(text.slice(from, to + 1));
  } catch (e) {
    throw new Error(`Not valid JSON: ${e instanceof Error ? e.message : "parse error"}`);
  }
  const list = Array.isArray(data) ? data : (data as { dishes?: unknown } | null)?.dishes;
  if (!Array.isArray(list) || list.length === 0) throw new Error('Expected a "dishes" list.');

  const taken = new Set(existing.map((d) => normName(d.name)));
  return list.map((raw, n) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const errors: string[] = [];
    const name = String(r.name ?? "").trim();
    if (!name) errors.push(`Dish ${n + 1} has no name.`);
    else if (taken.has(normName(name))) errors.push("You already have a dish with this name.");
    taken.add(normName(name));

    const seen = new Set<string>();
    const rows = Array.isArray(r.ingredients) ? r.ingredients : [];
    if (rows.length === 0) errors.push("It has no ingredients.");
    const ingredients = rows.map((x): Ingredient => {
      const row = (x ?? {}) as Record<string, unknown>;
      const ingName = String(row.name ?? "").trim();
      const unit = String(row.unit ?? "COUNT").toUpperCase() as Unit;
      const qty = row.qty === null || row.qty === undefined || row.qty === "" ? null : Number(row.qty);
      if (!ingName) errors.push("An ingredient has no name.");
      else if (seen.has(normName(ingName))) errors.push(`${ingName} is listed twice.`);
      seen.add(normName(ingName));
      if (!UNITS.some((u) => u.value === unit)) errors.push(`${ingName}: unit ${unit} is not allowed.`);
      if (qty !== null && !(qty > 0)) errors.push(`${ingName}: the quantity must be more than 0.`);
      const same = pantry.filter((i) => normName(i.name) === normName(ingName));
      const item = same.find((i) => factor(i.unit, unit) !== null);
      if (same.length > 0 && !item)
        errors.push(`${ingName} is kept in ${unitText(same[0].unit)}, which does not convert to ${unitText(unit)}.`);
      return {
        item: item?.id ?? null,
        name: ingName,
        qty: qty === null ? null : String(round3(qty)),
        unit,
        optional: row.optional === true,
      };
    });
    const servings = Math.round(Number(r.servings));
    return {
      input: { project, name, servings: servings > 0 ? servings : 4, notes: String(r.notes ?? ""), ingredients },
      errors,
    };
  });
}
