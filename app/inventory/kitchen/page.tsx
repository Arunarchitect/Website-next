"use client";

/* app/inventory/kitchen/page.tsx
 * What can be cooked now, what to use first and what is running out. */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fmtDate,
  fmtDay,
  fmtQty,
  getApiErrorMessage,
  listItems,
  listMyProjects,
  unitText,
  type Item,
  type Project,
} from "../inventoryApi";
import { copyText } from "../itemJson";
import { defaultProject, expiryInfo, isUseDue, sortItems, usageInfo } from "../itemView";
import {
  byReadiness,
  deleteDish,
  dishesForAi,
  listDishes,
  needText,
  niceQty,
  normName,
  pantryOf,
  usable,
  viewDish,
  wantItem,
  wantNeed,
  type Dish,
  type DishView,
  type Need,
  type Want,
} from "./kitchenApi";
import { ghost, input, primary } from "./ui";

const StockDialog = dynamic(() => import("../StockDialog"), { ssr: false });
const DishForm = dynamic(() => import("./DishForm"), { ssr: false });
const CookDialog = dynamic(() => import("./CookDialog"), { ssr: false });
const ShoppingDialog = dynamic(() => import("./ShoppingDialog"), { ssr: false });
const DishImport = dynamic(() => import("./DishImport"), { ssr: false });

// Same trick as the inventory page: lifts the root layout's max-w-7xl box here only
const FULL_WIDTH_CSS = "div:has(> main[data-kitchen]){max-width:none;margin:0;padding:0}";

const SOON_DAYS = 7;
const card = "rounded border border-slate-200 bg-white";

/** Low, empty, or gone within a week at the usual use. */
function runningOut(i: Item) {
  const u = usageInfo(i);
  const left = usable(i);
  const days = u?.runsOut ? Math.round((Date.parse(u.runsOut) - Date.now()) / 86_400_000) : null;
  if (left > 0 && !(left < Number(i.qty_needed)) && !(days !== null && days <= SOON_DAYS)) return null;
  return left <= 0 ? "None left" : u?.runsOut && days! <= SOON_DAYS ? `Till ${fmtDay(u.runsOut)}` : "Low";
}

export default function KitchenPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, setTick] = useState(0); // bump to load again

  const [search, setSearch] = useState("");
  const [people, setPeople] = useState("4");
  const [readyOnly, setReadyOnly] = useState(false);

  const [form, setForm] = useState<{ dish: Dish | null } | null>(null);
  const [cooking, setCooking] = useState<DishView | null>(null);
  const [shopping, setShopping] = useState<{ title: string; wants: Want[] } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [stockItem, setStockItem] = useState<Item | null>(null);
  const loadedProject = useRef<number | null>(null);

  const project = projects?.find((p) => p.id === projectId) ?? null;
  const canEdit = project?.can_edit ?? false;
  const servings = Math.max(1, Math.round(Number(people)) || 1);

  useEffect(() => {
    listMyProjects()
      .then((ps) => {
        setProjects(ps);
        const wanted = Number(new URLSearchParams(window.location.search).get("project"));
        const first = ps.find((p) => p.id === wanted) ?? defaultProject(ps);
        setProjectId(first?.id ?? null);
        if (!first) setLoading(false);
      })
      .catch((e) => {
        setError(getApiErrorMessage(e, "Couldn’t load your projects."));
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (projectId === null) return;
    let active = true;
    const url = new URL(window.location.href);
    url.searchParams.set("project", String(projectId));
    window.history.replaceState(window.history.state, "", url);
    if (loadedProject.current !== projectId) {
      setItems([]);
      setDishes([]);
    }
    setLoading(true);
    setError("");
    Promise.all([listItems(projectId), listDishes(projectId)])
      .then(([its, ds]) => {
        if (!active) return;
        loadedProject.current = projectId;
        setItems(its);
        setDishes(ds);
      })
      .catch((e) => active && setError(getApiErrorMessage(e, "Couldn’t load the kitchen.")))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [projectId, tick]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const q = normName(search);
  const pantry = useMemo(() => pantryOf(items), [items]);
  const views = useMemo(
    () => dishes.map((d) => viewDish(d, pantry, servings)).sort(byReadiness),
    [dishes, pantry, servings],
  );
  const ready = views.filter((v) => v.missing.length === 0).length;
  // Searching "rice" finds dishes called rice and dishes that use it
  const shownDishes = views.filter(
    (v) =>
      (!readyOnly || v.missing.length === 0) &&
      (!q || normName(v.dish.name).includes(q) || v.needs.some((n) => normName(n.name).includes(q))),
  );
  const stock = useMemo(() => sortItems(pantry.filter((i) => Number(i.qty_have) > 0), { key: "expiry", desc: false }), [pantry]);
  const shownStock = stock.filter(
    (i) =>
      !q ||
      [i.name, i.variant, i.brand, i.category_name, i.subcategory_name, i.location_name].some((s) => normName(s ?? "").includes(q)),
  );
  const low = useMemo(() => pantry.map((i) => ({ item: i, why: runningOut(i) })).filter((x) => x.why), [pantry]);
  const useDue = canEdit ? pantry.filter(isUseDue).length : 0;

  const mergeItems = useCallback(
    (changed: Item[]) => setItems((prev) => prev.map((i) => changed.find((c) => c.id === i.id) ?? i)),
    [],
  );
  const mergeDish = useCallback(
    (d: Dish) => setDishes((prev) => (prev.some((x) => x.id === d.id) ? prev.map((x) => (x.id === d.id ? d : x)) : [...prev, d])),
    [],
  );

  async function copy(text: string, message: string) {
    if (await copyText(text)) setNotice(message);
    else setError("Couldn’t copy to the clipboard.");
  }

  async function remove(d: Dish) {
    if (!window.confirm(`Delete the dish "${d.name}"? Your stock is not changed.`)) return;
    try {
      await deleteDish(d.id);
      setDishes((prev) => prev.filter((x) => x.id !== d.id));
    } catch (e) {
      setError(getApiErrorMessage(e, "Couldn’t delete the dish."));
    }
  }

  const toInventory = `/inventory${projectId ? `?project=${projectId}` : ""}`;

  if (projects?.length === 0)
    return (
      <main className="mx-auto max-w-3xl p-6 text-slate-700">
        You are not on any project yet. Ask your organisation admin to add you to a project.
      </main>
    );

  return (
    <main data-kitchen className="flex min-h-[70vh] flex-col gap-2 bg-slate-50 p-2 sm:p-3">
      <style dangerouslySetInnerHTML={{ __html: FULL_WIDTH_CSS }} />

      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-lg font-semibold text-slate-900">Kitchen</h1>
        {projects && projects.length > 1 ? (
          <select
            aria-label="Project"
            className={`${input} max-w-[16rem]`}
            value={projectId ?? ""}
            onChange={(e) => setProjectId(Number(e.target.value))}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.organisation_name} · {p.name}
              </option>
            ))}
          </select>
        ) : (
          project && <span className="text-sm text-slate-700">{project.name}</span>
        )}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Link href={toInventory} className={ghost}>
            Inventory
          </Link>
          {canEdit && (
            <>
              <button
                type="button"
                className={ghost}
                disabled={loading}
                onClick={() => copy(dishesForAi(pantry, dishes, servings), "Copied your stock for AI. Paste it into any AI chat, then use Paste dishes.")}
              >
                Copy for AI
              </button>
              <button type="button" className={ghost} disabled={loading} onClick={() => setImportOpen(true)}>
                Paste dishes
              </button>
              <button type="button" className={primary} disabled={loading} onClick={() => setForm({ dish: null })}>
                Add dish
              </button>
            </>
          )}
        </div>
      </header>

      {error && (
        <p role="alert" className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {error}{" "}
          <button type="button" className="underline" onClick={() => (projects ? setTick((t) => t + 1) : window.location.reload())}>
            Try again
          </button>
        </p>
      )}
      {notice && (
        <p role="status" className="rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {notice}
        </p>
      )}
      {useDue > 0 && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
          {useDue} item{useDue === 1 ? " has" : "s have"} usual use to confirm. Stock here is an estimate until then.{" "}
          <Link href={toInventory} className="font-semibold underline">
            Confirm
          </Link>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <input
          type="search"
          aria-label="Search dishes and stock"
          placeholder="Search a dish or something in stock, like rice"
          className={`${input} min-w-0 basis-full sm:flex-1 sm:basis-60`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="flex items-center gap-2">
          Cooking for
          <input
            type="number"
            min={1}
            max={1000}
            step={1}
            className={`${input} w-20`}
            value={people}
            onChange={(e) => setPeople(e.target.value)}
          />
          people
        </label>
        <div role="group" aria-label="Dishes shown" className="flex overflow-hidden rounded border border-slate-300 bg-white">
          {[false, true].map((r) => (
            <button
              key={String(r)}
              type="button"
              aria-pressed={readyOnly === r}
              onClick={() => setReadyOnly(r)}
              className={`px-3 py-1.5 ${readyOnly === r ? "bg-slate-800 text-white" : "hover:bg-slate-50"}`}
            >
              {r ? "Ready" : "All dishes"} <span className="font-semibold tabular-nums">{r ? ready : views.length}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid items-start gap-2 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Dishes">
          {loading && dishes.length === 0 ? (
            <div role="status" className="grid animate-pulse gap-2 md:grid-cols-2 2xl:grid-cols-3">
              <span className="sr-only">Loading…</span>
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-40 rounded bg-slate-200" />
              ))}
            </div>
          ) : dishes.length === 0 ? (
            <div className={`${card} p-6 text-sm text-slate-700`}>
              <p className="font-medium text-slate-900">No dishes yet.</p>
              {canEdit && (
                <p className="mt-1">
                  Add one yourself, or press Copy for AI to get ideas from what you have in stock.
                </p>
              )}
            </div>
          ) : shownDishes.length === 0 ? (
            <p className={`${card} p-6 text-sm text-slate-700`}>
              {readyOnly && !q ? "Nothing is fully in stock right now. Look under All dishes for the closest ones." : "No dishes match."}
            </p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
              {shownDishes.map((v) => (
                <DishCard
                  key={v.dish.id}
                  view={v}
                  canEdit={canEdit}
                  onCook={() => setCooking(v)}
                  onEdit={() => setForm({ dish: v.dish })}
                  onDelete={() => remove(v.dish)}
                  onListMissing={() => setShopping({ title: `Buy for ${v.dish.name}`, wants: v.missing.map(wantNeed) })}
                  onCopyMissing={() =>
                    copy([`For ${v.dish.name}:`, ...v.missing.map((n) => `- ${needText(n)}`)].join("\n"), "Copied what is missing.")
                  }
                />
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-2">
          <section className={card}>
            <h2 className="border-b border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900">
              In stock, use first <span className="font-normal text-slate-600">({shownStock.length})</span>
            </h2>
            {shownStock.length === 0 ? (
              <p className="px-3 py-3 text-sm text-slate-600">
                {loading ? "Loading…" : q ? "Nothing in stock matches." : "No consumables in stock. Mark items as Daily consumable in the inventory."}
              </p>
            ) : (
              <ul className="max-h-[26rem] divide-y divide-slate-100 overflow-y-auto">
                {shownStock.map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      className="flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                      onClick={() => setStockItem(i)}
                    >
                      <span className="min-w-0">
                        <span className="font-medium text-slate-900">{i.name}</span>{" "}
                        <span className="text-xs text-slate-500">
                          {[i.variant, i.brand, i.location_name].filter(Boolean).join(" · ")}
                        </span>
                        <Expiry item={i} />
                      </span>
                      <span className="shrink-0 tabular-nums text-slate-900">
                        {isUseDue(i) ? `≈${fmtQty(usageInfo(i)!.left)}` : fmtQty(i.qty_have)} {unitText(i.unit)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={card}>
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Running out <span className="font-normal text-slate-600">({low.length})</span>
              </h2>
              {low.length > 0 && (
                <span className="flex gap-3 text-xs">
                  <button
                    type="button"
                    className="font-semibold text-slate-900 underline"
                    onClick={() => setShopping({ title: "Buy what is running out", wants: low.map((x) => wantItem(x.item)) })}
                  >
                    Add to To buy
                  </button>
                  <button
                    type="button"
                    className="text-slate-700 underline"
                    onClick={() =>
                      copy(
                        ["To buy:", ...low.map(({ item: i, why }) => `- ${i.name} (${why!.toLowerCase()})`)].join("\n"),
                        "Copied the shopping list.",
                      )
                    }
                  >
                    Copy as text
                  </button>
                </span>
              )}
            </div>
            {low.length === 0 ? (
              <p className="px-3 py-3 text-sm text-slate-600">{loading ? "Loading…" : "Nothing is running out."}</p>
            ) : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {low.map(({ item: i, why }) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      className="flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                      onClick={() => setStockItem(i)}
                    >
                      <span className="font-medium text-slate-900">{i.name}</span>
                      <span className="shrink-0 text-xs font-medium text-amber-800">
                        {why}
                        {usable(i) > 0 && ` · ${fmtQty(usable(i))} ${unitText(i.unit)}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {form && project && canEdit && (
        <DishForm
          key={form.dish?.id ?? "new"}
          dish={form.dish}
          projectId={project.id}
          pantry={pantry}
          people={servings}
          onSaved={mergeDish}
          onClose={() => setForm(null)}
        />
      )}
      {cooking && canEdit && (
        <CookDialog
          view={cooking}
          people={servings}
          onCooked={(d, changed) => {
            mergeDish(d);
            mergeItems(changed);
            setNotice(`${d.name} saved as cooked.`);
          }}
          onClose={() => setCooking(null)}
        />
      )}
      {importOpen && project && canEdit && (
        <DishImport
          projectId={project.id}
          pantry={pantry}
          dishes={dishes}
          onSaved={mergeDish}
          onClose={() => setImportOpen(false)}
        />
      )}
      {shopping && (
        <ShoppingDialog title={shopping.title} wants={shopping.wants} onClose={() => setShopping(null)} />
      )}
      {stockItem && (
        <StockDialog
          key={stockItem.id}
          item={stockItem}
          canEdit={canEdit}
          onChanged={(i) => mergeItems([i])}
          onReviewUse={() => router.push(toInventory)}
          onClose={() => setStockItem(null)}
        />
      )}
    </main>
  );
}

function Expiry({ item }: { item: Item }) {
  const e = expiryInfo(item.next_expiry);
  if (!e) return null;
  return (
    <span
      title={fmtDate(item.next_expiry)}
      className={`block text-xs ${
        e.level === "expired" ? "font-semibold text-rose-700" : e.level === "soon" ? "font-semibold text-amber-800" : "text-slate-600"
      }`}
    >
      {e.text}
      {e.level === "expired" && Number(item.expired_qty) < Number(item.qty_have) && ` (${fmtQty(item.expired_qty)} ${unitText(item.unit)})`}
    </span>
  );
}

const needNote = (n: Need) =>
  n.state === "ok"
    ? ""
    : n.state === "unit"
      ? "kept in another unit"
      : n.state === "short"
        ? `only ${niceQty(n.have, n.ing.unit)}`
        : "none in stock";

function DishCard({
  view: v,
  canEdit,
  onCook,
  onEdit,
  onDelete,
  onListMissing,
  onCopyMissing,
}: {
  view: DishView;
  canEdit: boolean;
  onCook: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onListMissing: () => void;
  onCopyMissing: () => void;
}) {
  const ready = v.missing.length === 0;
  return (
    <li className={`${card} flex flex-col p-3 text-sm`}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 break-words text-base font-semibold text-slate-900">{v.dish.name}</h2>
        <span
          className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
            ready ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"
          }`}
        >
          {ready ? "Ready" : `Missing ${v.missing.length}`}
        </span>
      </div>
      {v.usesSoon.length > 0 && (
        <p className="mt-0.5 text-xs font-medium text-amber-800">
          Uses up {v.usesSoon.map((i) => `${i.name} (${expiryInfo(i.next_expiry)!.text.toLowerCase()})`).join(", ")}
        </p>
      )}
      <ul className="mt-2 space-y-0.5">
        {v.needs.map((n, k) => (
          <li key={n.ing.id ?? k} className="flex items-baseline gap-2">
            <span aria-hidden="true" className={`w-3 shrink-0 ${n.state === "ok" ? "text-emerald-700" : "text-amber-800"}`}>
              {n.state === "ok" ? "✓" : n.ing.optional ? "–" : "✕"}
            </span>
            <span className="min-w-0 flex-1 text-slate-800">
              {n.name}
              {n.ing.optional && <span className="text-xs text-slate-500"> optional</span>}
              {needNote(n) && <span className="text-xs text-amber-800"> · {needNote(n)}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-slate-600">
              {n.qty === null ? "to taste" : niceQty(n.qty, n.ing.unit)}
            </span>
          </li>
        ))}
      </ul>
      {v.dish.notes && (
        <details className="mt-2 text-slate-700">
          <summary className="cursor-pointer text-xs underline">How to make it</summary>
          <p className="mt-1 whitespace-pre-line text-sm">{v.dish.notes}</p>
        </details>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs">
        {canEdit && (
          <button
            type="button"
            className={ready ? "rounded bg-slate-800 px-3 py-1 text-sm text-white hover:bg-slate-900" : "rounded border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50"}
            aria-label={`Cooked ${v.dish.name}`}
            onClick={onCook}
          >
            Cooked it
          </button>
        )}
        {!ready && (
          <>
            <button
              type="button"
              className="font-semibold text-slate-900 underline"
              aria-label={`Add what ${v.dish.name} is missing to To buy`}
              onClick={onListMissing}
            >
              Add to To buy
            </button>
            <button type="button" className="text-slate-700 underline" onClick={onCopyMissing}>
              Copy missing
            </button>
          </>
        )}
        {v.dish.last_cooked && <span className="text-slate-500">Last made {fmtDate(v.dish.last_cooked)}</span>}
        {canEdit && (
          <span className="ml-auto flex gap-3">
            <button type="button" className="text-slate-700 underline" aria-label={`Edit ${v.dish.name}`} onClick={onEdit}>
              Edit
            </button>
            <button type="button" className="text-rose-700 underline" aria-label={`Delete ${v.dish.name}`} onClick={onDelete}>
              Delete
            </button>
          </span>
        )}
      </div>
    </li>
  );
}
