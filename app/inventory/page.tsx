"use client";

/* app/inventory/page.tsx
 * Full-width inventory screen. On desktop it fills the window: charts (which are
 * the filters) on the left, the table on the right, each scrolling on its own. */
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  STATUSES,
  createItem,
  deleteItem,
  getApiErrorMessage,
  listCategories,
  listItems,
  listLocations,
  listMyProjects,
  money,
  updateItem,
  type Category,
  type Condition,
  type Item,
  type ItemInput,
  type Location,
  type Project,
} from "./inventoryApi";
import type { SaveNames } from "./ItemForm";
import FilterCharts from "./FilterCharts";
import ItemList, { type RowActions } from "./ItemList";
import {
  NO_FILTERS,
  SORT_OPTIONS,
  chartBars,
  defaultProject,
  fullestProject,
  isExpiring,
  isUnrated,
  isUseDue,
  needsAction,
  passes,
  sortItems,
  type Filters,
  type Metric,
  type Sort,
  type SortKey,
  type Tab,
} from "./itemView";
import { copyText, inventoryForAiJson, itemsToJson } from "./itemJson";
import { resolveNames } from "./planApi";

// Dialogs are downloaded when first opened, not with the page.
const ItemForm = dynamic(() => import("./ItemForm"), { ssr: false });
const ImportPanel = dynamic(() => import("./ImportPanel"), { ssr: false });
const CategoryManager = dynamic(() => import("./CategoryManager"), { ssr: false });
const CustodianDialog = dynamic(() => import("./CustodianDialog"), { ssr: false });
const StockDialog = dynamic(() => import("./StockDialog"), { ssr: false });
const UsageDialog = dynamic(() => import("./UsageDialog"), { ssr: false });
const JsonPanel = dynamic(() => import("./JsonPanel"), { ssr: false });

const field =
  "rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-300";
const ghostBtn =
  "rounded border border-slate-300 bg-white px-2.5 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const menuBtn =
  "block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50";

/* The root layout centres every page in a max-w-7xl box with margins. This lifts
 * that box for this screen only; it goes away when the page unmounts. */
const FULL_WIDTH_CSS =
  "div:has(> main[data-inventory]){max-width:none;margin:0;padding:0}" +
  "@media (min-width:1024px){main[data-inventory]{height:max(28rem,calc(100dvh - var(--chrome,8rem)))}}";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "consumables", label: "Consumables" },
  { key: "expiring", label: "Expiring" },
  { key: "unrated", label: "Not rated" },
  { key: "attention", label: "Needs action" },
  { key: "lacking", label: "Lacking" },
];

/** Project in the URL (?project=), so a refresh or shared link keeps it. */
const urlProjectId = () => Number(new URLSearchParams(window.location.search).get("project")) || null;

function rememberProject(id: number) {
  const url = new URL(window.location.href);
  url.searchParams.set("project", String(id));
  window.history.replaceState(window.history.state, "", url);
}

const WIDE = "(min-width: 1024px)";
const watchWide = (cb: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const useWide = () =>
  useSyncExternalStore(
    watchWide,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );

export default function InventoryPage() {
  const wide = useWide();
  const [projects, setProjects] = useState<Project[] | null>(null); // null = still loading
  const [projectId, setProjectId] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [filters, setFilters] = useState<Filters>({ tab: "all", ...NO_FILTERS });
  const [status, setStatus] = useState(""); // "" = everything except disposed
  const [metric, setMetric] = useState<Metric>("items");
  const [sort, setSort] = useState<Sort>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [custodianItem, setCustodianItem] = useState<Item | null>(null);
  const [stockItem, setStockItem] = useState<Item | null>(null);
  const [usageOpen, setUsageOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);

  const mainRef = useRef<HTMLElement>(null);
  const toolsRef = useRef<HTMLDetailsElement>(null);
  const currentProject = useRef<number | null>(null); // project on screen right now
  const requestNo = useRef(0); // only the latest load may write to the screen

  const project = projects?.find((p) => p.id === projectId) ?? null;
  const orgId = project?.organisation_id ?? null;
  const canEdit = project?.can_edit ?? false;

  const organisations = useMemo(
    () => [...new Map((projects ?? []).map((p) => [p.organisation_id, p.organisation_name]))],
    [projects],
  );
  const orgProjects = useMemo(
    () => (projects ?? []).filter((p) => p.organisation_id === orgId),
    [projects, orgId],
  );

  const patchFilters = useCallback((patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch })), []);
  const clearFilters = useCallback(() => {
    setFilters((f) => ({ ...f, ...NO_FILTERS }));
    setStatus("");
  }, []);

  // ── Size: fill the window between the site header and footer ──────────
  useEffect(() => {
    const measure = () => {
      const el = mainRef.current;
      if (!el) return;
      const above = el.getBoundingClientRect().top + window.scrollY;
      const below = document.querySelector("footer")?.getBoundingClientRect().height ?? 0;
      el.style.setProperty("--chrome", `${Math.round(above + below)}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // ── Loading ───────────────────────────────────────────────────────────
  const loadProjects = useCallback(() => {
    // A project in the URL starts loading at once, without waiting for the list.
    const wanted = urlProjectId();
    if (wanted) setProjectId(wanted);
    listMyProjects()
      .then((ps) => {
        setProjects(ps);
        const first = ps.find((p) => p.id === wanted) ?? defaultProject(ps);
        setProjectId(first?.id ?? null);
      })
      .catch((e) => {
        setError(getApiErrorMessage(e, "Couldn’t load your projects."));
        setLoadFailed(true);
        setLoading(false);
      });
  }, []);
  useEffect(loadProjects, [loadProjects]);

  const reload = useCallback(async () => {
    // A write that finishes after a project switch must not load the old project.
    if (projectId == null || currentProject.current !== projectId) return;
    const req = ++requestNo.current;
    const [its, locs, cats] = await Promise.all([
      listItems(projectId),
      listLocations(projectId),
      listCategories(projectId),
    ]);
    if (req !== requestNo.current) return;
    setItems(its);
    setLocations(locs);
    setCategories(cats);
    setLoadFailed(false);
    const ids = new Set(its.map((i) => i.id));
    setSelected((prev) => new Set([...prev].filter((id) => ids.has(id))));
  }, [projectId]);

  const loadProject = useCallback(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setError("");
    reload()
      .catch((e) => {
        if (!active) return;
        setLoadFailed(true);
        setError(getApiErrorMessage(e, "Couldn’t load the inventory."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reload]);

  // New project: drop everything that belongs to the previous one, then load.
  useEffect(() => {
    if (projectId == null) return;
    currentProject.current = projectId;
    rememberProject(projectId);
    setItems([]);
    setLocations([]);
    setCategories([]);
    clearFilters();
    patchFilters({ tab: "all" });
    setSelected(new Set());
    return loadProject();
  }, [projectId, loadProject, clearFilters, patchFilters]);

  function retry() {
    if (projects === null) {
      setError("");
      setLoadFailed(false);
      setLoading(true);
      loadProjects();
      if (projectId != null) loadProject();
    } else loadProject();
  }

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // ── What is on screen ─────────────────────────────────────────────────
  // Items with the chosen status. Disposed things are left out unless asked for,
  // so they never count as owned, lacking or worth anything.
  const pool = useMemo(
    () => items.filter((i) => (status === "ALL" ? true : status ? i.status === status : i.status !== "DISPOSED")),
    [items, status],
  );
  const counts = useMemo(
    () => ({
      all: pool.length,
      consumables: pool.filter((i) => i.is_consumable).length,
      expiring: pool.filter(isExpiring).length,
      unrated: pool.filter(isUnrated).length,
      attention: pool.filter(needsAction).length,
      lacking: pool.filter((i) => Number(i.gap) > 0).length,
    }),
    [pool],
  );
  const useDue = useMemo(() => (canEdit ? items.filter(isUseDue) : []), [items, canEdit]);
  const applied = useDeferredValue(filters); // typing stays smooth on long lists
  const visible = useMemo(() => {
    // Food views start with what has to be used first
    const byExpiry = applied.tab === "expiring" || applied.tab === "consumables";
    return sortItems(
      pool.filter((i) => passes(i, applied)),
      sort ?? (byExpiry ? { key: "expiry", desc: false } : null),
    );
  }, [pool, applied, sort]);
  const charts = useMemo(() => chartBars(pool, applied, metric), [pool, applied, metric]);
  const totalCost = useMemo(() => visible.reduce((sum, i) => sum + Number(i.cost ?? 0), 0), [visible]);

  const { tab, ...rest } = filters;
  const filterCount = Object.values(rest).filter(Boolean).length + (status ? 1 : 0);
  const chartFilterCount = [filters.category, filters.subcategory, filters.custodian, filters.condition].filter(
    Boolean,
  ).length;

  const hiddenSelected = useMemo(() => {
    const shown = new Set(visible.map((i) => i.id));
    return [...selected].filter((id) => !shown.has(id)).length;
  }, [selected, visible]);

  // ── Writes ────────────────────────────────────────────────────────────
  /** Reloads after a successful write. A failed reload is reported on the page
   * and not thrown, so a dialog never offers to save the same thing twice. */
  const reloadAfterSave = useCallback(async () => {
    try {
      await reload();
    } catch (e) {
      setError(getApiErrorMessage(e, "Saved, but the list could not be refreshed."));
    }
  }, [reload]);

  async function handleSave(values: ItemInput, names: SaveNames) {
    const ids = await resolveNames(values.project, names, locations, categories);
    const payload = { ...values, ...ids };
    if (editing) await updateItem(editing.id, payload);
    else await createItem(payload);
    await reloadAfterSave();
  }

  async function saveCustodians(item: Item, ids: number[]) {
    await updateItem(item.id, { custodians: ids });
    await reloadAfterSave();
  }

  // Stable, so unchanged rows are not redrawn
  const actions = useMemo<RowActions>(
    () => ({
      toggle: (id) =>
        setSelected((prev) => {
          const next = new Set(prev);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
      edit: (item) => {
        setEditing(item);
        setFormOpen(true);
      },
      editCustodians: setCustodianItem,
      openStock: setStockItem,
      setCondition: async (item, condition) => {
        const show = (value: Condition) =>
          setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, condition: value } : i)));
        show(condition);
        try {
          await updateItem(item.id, { condition });
        } catch (e) {
          show(item.condition);
          setError(getApiErrorMessage(e, "Couldn’t change the condition."));
        }
      },
      remove: async (item) => {
        if (!window.confirm(`Delete "${item.name}"?`)) return;
        try {
          await deleteItem(item.id);
        } catch (e) {
          setError(getApiErrorMessage(e, "Couldn’t delete the item."));
          return;
        }
        await reloadAfterSave();
      },
    }),
    [reloadAfterSave],
  );

  /** Puts one changed item into the list without reloading everything. */
  const replaceItem = useCallback(
    (item: Item) => setItems((prev) => prev.map((i) => (i.id === item.id ? item : i))),
    [],
  );

  const toggleAll = useCallback(
    () =>
      setSelected((prev) => {
        const next = new Set(prev);
        const all = visible.every((i) => prev.has(i.id));
        visible.forEach((i) => (all ? next.delete(i.id) : next.add(i.id)));
        return next;
      }),
    [visible],
  );

  const toggleSort = useCallback(
    (key: SortKey) => setSort((s) => (s?.key !== key ? { key, desc: false } : s.desc ? null : { key, desc: true })),
    [],
  );

  async function copySelected() {
    const chosen = items.filter((i) => selected.has(i.id));
    if (!project || chosen.length === 0) return;
    const ok = await copyText(itemsToJson(chosen, project));
    if (ok) setNotice(`Copied JSON of ${chosen.length} item${chosen.length === 1 ? "" : "s"}.`);
    else setError("Couldn’t copy to the clipboard.");
  }

  async function copyForAi() {
    if (!project) return;
    const r = inventoryForAiJson(items, project, categories, locations);
    if (!(await copyText(r.json))) return setError("Couldn’t copy to the clipboard.");
    const cut = r.truncated ? ` Only the first ${r.count} of ${items.length} fit.` : "";
    setNotice(`Copied ${r.count} item${r.count === 1 ? "" : "s"} for AI.${cut} Write your change in "request".`);
  }

  const tools = [
    { label: "Categories", run: () => setCategoriesOpen(true) },
    { label: "Import", run: () => setImportOpen(true) },
    { label: "Copy for AI", run: copyForAi },
    { label: "Paste JSON", run: () => setJsonOpen(true) },
  ];

  const selectionBar = (
    <>
      <span>
        {selected.size} selected
        {hiddenSelected > 0 && ` (${hiddenSelected} hidden by filters)`}
      </span>
      <button type="button" onClick={copySelected} className="underline">
        Copy JSON
      </button>
      <button type="button" className="underline" onClick={() => setSelected(new Set())}>
        Clear selection
      </button>
    </>
  );

  const chartPanel = (
    <FilterCharts
      charts={charts}
      filters={filters}
      metric={metric}
      loading={loading}
      onMetric={setMetric}
      onFilter={patchFilters}
    />
  );

  const list =
    loading || visible.length === 0 ? (
      <div className="px-3 py-3 text-center text-sm text-slate-600">
        {loading ? (
          <div role="status" className="animate-pulse space-y-2">
            <span className="sr-only">Loading…</span>
            {Array.from({ length: 12 }, (_, n) => (
              <div key={n} className="h-6 rounded bg-slate-100" />
            ))}
          </div>
        ) : loadFailed ? (
          <p className="py-10">
            The inventory could not be loaded.{" "}
            <button type="button" className="underline" onClick={retry}>
              Try again
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="py-10">{canEdit ? "No items yet. Add one, or import your sheet." : "No items yet."}</p>
        ) : (
          <p className="py-10">
            No items match.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => {
                clearFilters();
                patchFilters({ tab: "all" });
              }}
            >
              Show all items
            </button>
          </p>
        )}
      </div>
    ) : (
      <ItemList
        items={visible}
        selected={selected}
        canEdit={canEdit}
        wide={wide}
        sort={sort}
        totalCost={totalCost}
        onSort={toggleSort}
        onToggleAll={toggleAll}
        actions={actions}
      />
    );

  if (projects?.length === 0)
    return (
      <main className="mx-auto max-w-3xl p-6 text-slate-700">
        You are not on any project yet. Ask your organisation admin to add you to a project.
      </main>
    );

  return (
    <main ref={mainRef} data-inventory className="flex flex-col gap-2 bg-slate-50 p-2 sm:p-3">
      <style dangerouslySetInnerHTML={{ __html: FULL_WIDTH_CSS }} />

      {/* ── Row 1: which inventory, and tools ───────────────────────────── */}
      <header className="relative flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-lg font-semibold text-slate-900">Inventory</h1>
        {organisations.length > 1 && (
          <select
            aria-label="Organisation"
            className={`${field} max-w-[14rem]`}
            value={orgId ?? ""}
            onChange={(e) =>
              setProjectId(
                fullestProject((projects ?? []).filter((p) => p.organisation_id === Number(e.target.value)))?.id ??
                  null,
              )
            }
          >
            {organisations.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        {orgProjects.length > 1 ? (
          <select
            aria-label="Project"
            className={`${field} max-w-[14rem]`}
            value={projectId ?? ""}
            onChange={(e) => setProjectId(Number(e.target.value))}
          >
            {orgProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          project && <span className="text-sm text-slate-700">{project.name}</span>
        )}

        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <Link href={`/inventory/kitchen${projectId ? `?project=${projectId}` : ""}`} className={ghostBtn}>
            Kitchen
          </Link>
          <Link href="/inventory/plans" className={ghostBtn}>
            Plans
          </Link>
          {canEdit && (
            <>
              {tools.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={t.run}
                  disabled={loading}
                  className={`${ghostBtn} hidden lg:inline-block`}
                >
                  {t.label}
                </button>
              ))}
              <details ref={toolsRef} className="lg:hidden">
                <summary className={`${ghostBtn} cursor-pointer list-none`}>More ▾</summary>
                <div className="absolute left-0 top-full z-30 mt-1 w-48 rounded border border-slate-200 bg-white py-1 shadow-lg">
                  {tools.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      disabled={loading}
                      className={menuBtn}
                      onClick={() => {
                        toolsRef.current?.removeAttribute("open");
                        t.run();
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </details>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
                disabled={loading || loadFailed}
                className="rounded bg-slate-800 px-3 py-1 text-sm text-white hover:bg-slate-900 disabled:opacity-60"
              >
                Add item
              </button>
            </>
          )}
          {project && !canEdit && (
            <span className="rounded bg-slate-200 px-2.5 py-1 text-sm text-slate-700">View only</span>
          )}
        </div>
      </header>

      {error && (
        <p role="alert" className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {error}{" "}
          <button type="button" className="underline" onClick={() => setError("")}>
            Dismiss
          </button>
        </p>
      )}

      {useDue.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
          <span>
            <strong className="font-semibold">Confirm what was used:</strong>{" "}
            {useDue.slice(0, 4).map((i) => i.name).join(", ")}
            {useDue.length > 4 && ` and ${useDue.length - 4} more`}
          </span>
          <button
            type="button"
            className="rounded bg-slate-800 px-3 py-0.5 text-white hover:bg-slate-900"
            onClick={() => setUsageOpen(true)}
          >
            Review
          </button>
        </div>
      )}

      {/* ── Row 2: views, search, filters ───────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <nav
          aria-label="Views"
          className="grid w-full grid-cols-3 overflow-hidden rounded border border-slate-300 bg-white sm:flex sm:w-auto"
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => patchFilters({ tab: t.key })}
              aria-pressed={tab === t.key}
              className={`border-l border-slate-200 px-2 py-1 text-xs first:border-l-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400 sm:px-3 sm:text-sm ${
                tab === t.key ? "bg-slate-800 text-white" : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              {t.label} <span className="block font-semibold tabular-nums sm:inline">{loading ? "–" : counts[t.key]}</span>
            </button>
          ))}
        </nav>
        <input
          type="search"
          aria-label="Search items"
          className={`${field} min-w-0 basis-full sm:flex-1 sm:basis-48`}
          placeholder="Search name, code, category, place, person…"
          value={filters.search}
          onChange={(e) => patchFilters({ search: e.target.value })}
        />
        <select
          aria-label="Location"
          className={`${field} min-w-0 flex-1 basis-[45%] sm:max-w-[12rem] sm:flex-none sm:basis-auto`}
          value={filters.location}
          onChange={(e) => patchFilters({ location: e.target.value })}
        >
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          <option value="none">No location</option>
        </select>
        <select
          aria-label="Status"
          className={`${field} min-w-0 flex-1 basis-[45%] sm:max-w-[12rem] sm:flex-none sm:basis-auto`}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Not disposed</option>
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
          <option value="ALL">Any status</option>
        </select>
        {!wide && (
          <select
            aria-label="Sort by"
            className={`${field} min-w-0 flex-1 basis-[45%] sm:flex-none sm:basis-auto`}
            value={sort ? `${sort.key}:${sort.desc ? "desc" : "asc"}` : ""}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(":");
              setSort(key ? { key: key as SortKey, desc: dir === "desc" } : null);
            }}
          >
            <option value="">Default order</option>
            {SORT_OPTIONS.flatMap((s) => [
              <option key={`${s.key}:asc`} value={`${s.key}:asc`}>
                {s.label} ↑
              </option>,
              <option key={`${s.key}:desc`} value={`${s.key}:desc`}>
                {s.label} ↓
              </option>,
            ])}
          </select>
        )}
        <button type="button" onClick={clearFilters} disabled={filterCount === 0} className={`${ghostBtn} flex-1 sm:flex-none`}>
          Clear filters{filterCount > 0 && ` (${filterCount})`}
        </button>
      </div>

      {/* ── Charts + list ───────────────────────────────────────────────── */}
      {wide ? (
        <div className="flex min-h-0 flex-1 gap-2">
          <aside
            aria-label="Filter by chart"
            className="w-60 shrink-0 overflow-y-auto rounded border border-slate-200 bg-white p-2 xl:w-64"
          >
            {chartPanel}
          </aside>
          <section
            aria-label="Items"
            className="flex min-w-0 flex-1 flex-col overflow-hidden rounded border border-slate-200 bg-white"
          >
            <div className="relative min-h-0 flex-1 overflow-auto">{list}</div>
            <div className="flex min-h-[2.25rem] flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 bg-slate-100 px-3 py-1 text-sm text-slate-700">
              {selected.size > 0 ? selectionBar : (
                <span role="status">
                  {notice || (loading ? "Loading…" : `Showing ${visible.length} of ${pool.length} items`)}
                </span>
              )}
              {selected.size > 0 && notice && <span role="status">{notice}</span>}
              {totalCost > 0 && (
                <span className="ml-auto">
                  Total cost <strong className="font-semibold text-slate-900">{money(totalCost)}</strong>
                </span>
              )}
            </div>
          </section>
        </div>
      ) : (
        <>
          <details className="rounded border border-slate-200 bg-white">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-800">
              Charts and filters{chartFilterCount > 0 && ` (${chartFilterCount} on)`}
            </summary>
            <div className="border-t border-slate-200 p-2">{chartPanel}</div>
          </details>
          {(selected.size > 0 || notice) && (
            <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 shadow">
              {selected.size > 0 && selectionBar}
              {notice && <span role="status">{notice}</span>}
            </div>
          )}
          {list}
        </>
      )}

      {/* Dialogs */}
      {formOpen && project && canEdit && (
        <ItemForm
          key={editing?.id ?? "new"}
          item={editing}
          projectId={project.id}
          members={project.members}
          locations={locations}
          categories={categories}
          onSave={handleSave}
          onClose={() => setFormOpen(false)}
        />
      )}
      {importOpen && project && canEdit && (
        <ImportPanel projectId={project.id} onDone={reload} onClose={() => setImportOpen(false)} />
      )}
      {categoriesOpen && project && canEdit && (
        <CategoryManager
          projectId={project.id}
          categories={categories}
          onChanged={reload}
          onClose={() => setCategoriesOpen(false)}
        />
      )}
      {custodianItem && project && canEdit && (
        <CustodianDialog
          key={custodianItem.id}
          item={custodianItem}
          members={project.members}
          onSave={(ids) => saveCustodians(custodianItem, ids)}
          onClose={() => setCustodianItem(null)}
        />
      )}
      {stockItem && project && (
        <StockDialog
          key={stockItem.id}
          item={stockItem}
          canEdit={canEdit}
          onChanged={replaceItem}
          onReviewUse={() => {
            setStockItem(null);
            setUsageOpen(true);
          }}
          onClose={() => setStockItem(null)}
        />
      )}
      {usageOpen && canEdit && (
        <UsageDialog items={useDue} onChanged={replaceItem} onClose={() => setUsageOpen(false)} />
      )}
      {jsonOpen && project && canEdit && (
        <JsonPanel projectId={project.id} items={items} onDone={reload} onClose={() => setJsonOpen(false)} />
      )}
    </main>
  );
}
