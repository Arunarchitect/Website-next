/* eslint-disable @typescript-eslint/no-explicit-any */
import axios from "axios";

// Same client setup as productApi.ts
const API_BASE_URL = process.env.NEXT_PUBLIC_HOST;
const API_URL = `${API_BASE_URL}/api`;

const getAuthToken = (): string | null => {
  if (typeof window === "undefined") return null;
  return (
    localStorage.getItem("access") ||
    localStorage.getItem("access_token") ||
    sessionStorage.getItem("access") ||
    null
  );
};

function redirectToLogin() {
  if (typeof window === "undefined") return;

  const current = window.location.pathname + window.location.search;
  const shouldAttachNext = current && current !== "/" && !current.startsWith("/auth/login");

  const target = shouldAttachNext
    ? `/auth/login?next=${encodeURIComponent(current)}`
    : "/auth/login";

  if (window.location.pathname + window.location.search !== target) {
    window.location.href = target;
  }
}

export const apiClient = axios.create({
  baseURL: API_URL,
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  withCredentials: true,
});

apiClient.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      redirectToLogin();
    }
    return Promise.reject(error);
  }
);

function unwrapList<T>(data: any): T[] {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.results)) return data.results;
  return [];
}

// ── Choices (keep in sync with inventory/models.py) ─────────────────────
// Categories are NOT here — they are per-project data (Category/SubCategory).
export const STATUSES = [
  { value: "IN_USE", label: "In use" },
  { value: "SPARE", label: "Spare" },
  { value: "STORED", label: "Stored" },
  { value: "DISPOSED", label: "Disposed / given away" },
] as const;

export const CONDITIONS = [
  { value: "GOOD", label: "Good" },
  { value: "FAIR", label: "Fair" },
  { value: "POOR", label: "Poor" },
  { value: "BROKEN", label: "Broken" },
] as const;

export const ACTIONS = [
  { value: "NONE", label: "OK" },
  { value: "REPAIR", label: "Repair" },
  { value: "REPLACE", label: "Replace" },
  { value: "BUY_MORE", label: "Buy more" },
  { value: "DISPOSE", label: "Dispose" },
] as const;

// `short` is what is printed next to numbers. Count prints nothing.
export const UNITS = [
  { value: "COUNT", label: "Count (nos)", short: "" },
  { value: "G", label: "Gram (g)", short: "g" },
  { value: "KG", label: "Kilogram (kg)", short: "kg" },
  { value: "MM", label: "Millimetre (mm)", short: "mm" },
  { value: "CM", label: "Centimetre (cm)", short: "cm" },
  { value: "M", label: "Metre (m)", short: "m" },
  { value: "M2", label: "Square metre (m²)", short: "m²" },
  { value: "M3", label: "Cubic metre (m³)", short: "m³" },
  { value: "ML", label: "Millilitre (ml)", short: "ml" },
  { value: "L", label: "Litre (L)", short: "L" },
] as const;

export type Status = (typeof STATUSES)[number]["value"];
export type Condition = (typeof CONDITIONS)[number]["value"] | "";
export type ActionValue = (typeof ACTIONS)[number]["value"];
export type Unit = (typeof UNITS)[number]["value"];

// ── Types ───────────────────────────────────────────────────────────────
export interface Member {
  id: number;
  name: string;
}

export interface Project {
  id: number;
  name: string;
  organisation_id: number;
  organisation_name: string;
  can_edit: boolean;
  item_count?: number; // items that are not disposed
  members: Member[];
}

export interface Location {
  id: number;
  project: number;
  name: string;
  item_count?: number;
}

export interface SubCategory {
  id: number;
  category: number;
  name: string;
  item_count?: number;
}

export interface Category {
  id: number;
  project: number;
  name: string;
  item_count?: number;
  subcategories: SubCategory[];
}

export interface Item {
  id: number;
  project: number;
  seq: number;
  code: string;
  name: string;
  variant: string;
  color: string; // "#RRGGBB" or "" (not set)
  category: number | null;
  category_name: string;
  subcategory: number | null;
  subcategory_name: string;
  location: number | null;
  location_name: string;
  custodians: number[];
  custodian_details: Member[];
  status: Status;
  condition: Condition;
  unit: Unit;
  qty_have: string; // decimals arrive as strings from DRF, e.g. "2.500"
  qty_needed: string;
  gap: string; // read-only, max(needed - have, 0)
  rate: string | null; // per unit; DRF sends decimals as strings
  cost: string | null; // rate × qty_have, read-only
  action: ActionValue;
  is_consumable: boolean; // rice, oil, soap: stock is kept as refills
  shelf_life_days: number | null; // fills in the expiry of a refill
  next_expiry: string | null; // read-only, earliest expiry still in stock
  expired_qty: string; // read-only, part of qty_have that is past its expiry
  use_qty: string | null; // usual use: this much…
  use_every_days: number | null; // …every this many days
  use_since: string | null; // read-only, use is confirmed up to this day
  brand: string;
  purchase_date: string | null;
  warranty_until: string | null;
  remarks: string;
}

// Quantities may be sent as numbers or strings; DRF accepts both.
export type ItemInput = Omit<
  Item,
  | "id" | "seq" | "code" | "gap" | "cost" | "next_expiry" | "expired_qty" | "use_since"
  | "category_name" | "subcategory_name" | "location_name" | "custodian_details"
  | "qty_have" | "qty_needed"
> & {
  qty_have: number | string;
  qty_needed: number | string;
  expiry?: string | null; // of the opening stock, when an item becomes a consumable
};

/** One refill of a consumable, with its own price and expiry. */
export interface StockBatch {
  id: number;
  item: number;
  qty_bought: string;
  qty_left: string;
  price_paid: string | null; // total for the refill
  rate: string | null; // per unit, read-only
  bought_on: string;
  expiry: string | null;
  shop: string;
  note: string;
  created_at: string;
}

export interface StockMove {
  id: number;
  batch: number;
  kind: "REFILL" | "USE" | "WASTE" | "RECOUNT";
  qty: string; // + in, - out
  cost: string | null;
  note: string;
  by: string;
  created_at: string;
}

export interface Stock {
  item: Item;
  batches: StockBatch[];
  moves: StockMove[];
}

export interface ImportResult {
  created: number;
  skipped: number;
  categories_created: number;
  subcategories_created: number;
  unmatched_custodians: string[];
}

export interface BulkRowResult {
  index: number;
  code: string;
  name: string;
  status: "create" | "update" | "unchanged" | "error";
  errors: string[];
  warnings: string[];
  changes: string[];
}

export interface BulkResult {
  ok: boolean;
  dry_run: boolean;
  applied: boolean;
  summary: { create: number; update: number; unchanged: number; error: number };
  rows: BulkRowResult[];
}

// ── Calls ───────────────────────────────────────────────────────────────
export async function listMyProjects(): Promise<Project[]> {
  const res = await apiClient.get("/inventory/my-projects/");
  return unwrapList<Project>(res.data);
}

export async function listItems(project: number): Promise<Item[]> {
  const res = await apiClient.get("/inventory/items/", { params: { project } });
  return unwrapList<Item>(res.data);
}

export async function createItem(data: ItemInput): Promise<Item> {
  return (await apiClient.post("/inventory/items/", data)).data;
}

export async function updateItem(id: number, data: Partial<ItemInput>): Promise<Item> {
  return (await apiClient.patch(`/inventory/items/${id}/`, data)).data;
}

export async function deleteItem(id: number): Promise<void> {
  await apiClient.delete(`/inventory/items/${id}/`);
}

export async function listLocations(project: number): Promise<Location[]> {
  const res = await apiClient.get("/inventory/locations/", { params: { project } });
  return unwrapList<Location>(res.data);
}

export async function createLocation(project: number, name: string): Promise<Location> {
  return (await apiClient.post("/inventory/locations/", { project, name })).data;
}

export async function listCategories(project: number): Promise<Category[]> {
  const res = await apiClient.get("/inventory/categories/", { params: { project } });
  return unwrapList<Category>(res.data);
}

export async function createCategory(project: number, name: string): Promise<Category> {
  return (await apiClient.post("/inventory/categories/", { project, name })).data;
}

export async function updateCategory(id: number, name: string): Promise<Category> {
  return (await apiClient.patch(`/inventory/categories/${id}/`, { name })).data;
}

export async function deleteCategory(id: number): Promise<void> {
  await apiClient.delete(`/inventory/categories/${id}/`);
}

export async function createSubCategory(category: number, name: string): Promise<SubCategory> {
  return (await apiClient.post("/inventory/subcategories/", { category, name })).data;
}

export async function updateSubCategory(id: number, name: string): Promise<SubCategory> {
  return (await apiClient.patch(`/inventory/subcategories/${id}/`, { name })).data;
}

export async function deleteSubCategory(id: number): Promise<void> {
  await apiClient.delete(`/inventory/subcategories/${id}/`);
}

export async function importRows(
  project: number,
  rows: Record<string, string>[]
): Promise<ImportResult> {
  return (await apiClient.post("/inventory/items/import/", { project, rows })).data;
}

/** Validates (dryRun = true) or applies (dryRun = false) a list of items as one transaction. */
export async function bulkItems(
  project: number,
  items: unknown[],
  dryRun: boolean
): Promise<BulkResult> {
  return (
    await apiClient.post("/inventory/items/bulk/", { project, items, dry_run: dryRun })
  ).data;
}

// ── Stock of consumables ────────────────────────────────────────────────
export async function getStock(itemId: number): Promise<Stock> {
  return (await apiClient.get(`/inventory/items/${itemId}/stock/`)).data;
}

export async function stockAction(
  itemId: number,
  action: "refill" | "use" | "waste" | "recount" | "confirm-use",
  body: Record<string, string | number | null>
): Promise<Stock> {
  return (await apiClient.post(`/inventory/items/${itemId}/${action}/`, body)).data;
}

export async function updateBatch(id: number, body: Partial<StockBatch>): Promise<void> {
  await apiClient.patch(`/inventory/stock-batches/${id}/`, body);
}

export async function deleteBatch(id: number): Promise<void> {
  await apiClient.delete(`/inventory/stock-batches/${id}/`);
}

// ── Helpers ─────────────────────────────────────────────────────────────
export const labelOf = (list: readonly { value: string; label: string }[], value: string) =>
  list.find((o) => o.value === value)?.label ?? value;

/** Short unit text for display: "kg", "m²"; "" for count. */
export const unitShort = (unit: string) =>
  UNITS.find((u) => u.value === unit)?.short ?? "";

/** Unit text for table columns: "kg", "m²", and "nos" for count. */
export const unitText = (unit: string) => unitShort(unit) || "nos";

/** "2.500" -> "2.5", "3.000" -> "3". Blank -> "—". */
export const fmtQty = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === ""
    ? "—"
    : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 });

/** Formats an amount in rupees, e.g. "20000.00" -> "₹20,000". Blank -> "—". */
export const money = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === ""
    ? "—"
    : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Today where the user is, as YYYY-MM-DD. */
export const todayISO = () => {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

/** YYYY-MM-DD plus a number of days, without time zone surprises. */
export function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2027-01-15" -> "15 Jan", with the year only when it is over 300 days away. */
export const fmtDay = (iso: string | null) =>
  iso && Math.abs(Date.parse(iso) - Date.now()) < 300 * 86_400_000
    ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
    : fmtDate(iso);

/** "2027-01-15" -> "15 Jan 2027". Also takes a full timestamp. */
export const fmtDate = (v: string | null) =>
  v
    ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";

/** Turns an axios/DRF error into a readable string. Shows `detail` when
 * present, otherwise every field error ("name: This field is required."). */
export function getApiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as unknown;
    if (data && typeof data === "object") {
      const d = data as Record<string, unknown>;
      if (typeof d.detail === "string") return d.detail;
      const parts = Object.entries(d).map(
        ([field, msg]) => `${field}: ${Array.isArray(msg) ? msg.join(" ") : String(msg)}`
      );
      if (parts.length) return parts.join(" | ");
    }
    if (typeof err.message === "string" && err.message) return err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}