"use client";

// Building blocks shared by the viewer's Stats panel and the Space dashboard page.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import "./stats.css";
import {
  AREA_K,
  AU,
  compute,
  downloadCsv,
  mergeSettings,
  money,
  num,
  OTHER,
  OTHER_COLOR,
  UNZONED,
  val,
  VOL_K,
  VU,
  areaOf,
  volOf,
  zonesOf,
} from "./stats";
import type { Basis, Calc, Filters, Settings, SpaceRow, StatsData, Unit } from "./stats";

export type ShowFn = (ids: number[], isolate: boolean) => void;
export type ColorMap = Map<number, [number, number, number, number]>;

// ---------- State: data + settings (saved per file, shared by panel and dashboard) ----------
export function useStats(fileName: string, load: (() => Promise<StatsData | null>) | null) {
  const [data, setData] = useState<StatsData | null>(null);
  const [err, setErr] = useState("");
  const [s, setS] = useState<Settings | null>(null);
  const key = `ifc-stats:${fileName}`;

  useEffect(() => {
    if (!load) return;
    let live = true;
    load()
      .then((d) => {
        if (!live || !d) return;
        let saved: Partial<Settings> = {};
        try {
          saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        } catch {}
        setData(d);
        setS(mergeSettings(d, saved));
      })
      .catch((e) => live && setErr(String(e)));
    return () => {
      live = false;
    };
  }, [load, key]);

  useEffect(() => {
    if (!s) return;
    try {
      localStorage.setItem(key, JSON.stringify(s));
    } catch {}
  }, [s, key]);

  const patch = useCallback((p: Partial<Settings>) => setS((c) => (c ? { ...c, ...p } : c)), []);
  const patchF = useCallback((p: Partial<Filters>) => setS((c) => (c ? { ...c, filters: { ...c.filters, ...p } } : c)), []);
  const patchC = useCallback((p: Partial<Settings["cost"]>) => setS((c) => (c ? { ...c, cost: { ...c.cost, ...p } } : c)), []);
  const patchL = useCallback((p: Partial<Settings["limits"]>) => setS((c) => (c ? { ...c, limits: { ...c.limits, ...p } } : c)), []);
  const calc = useMemo(() => (data && s ? compute(data, s) : null), [data, s]);
  return { data, err, s, calc, patch, patchF, patchC, patchL };
}

// Colour the filtered spaces by zone while `on`; removed when off or unmounted.
export function useZoneColours(calc: Calc | null, s: Settings | null, onColors: (m: ColorMap | null) => void) {
  useEffect(() => {
    if (!calc || !s) return;
    if (!s.colour) return onColors(null);
    const m: ColorMap = new Map();
    for (const r of calc.rows) {
      const z = zonesOf(r, s.filters.scheme).find((x) => !s.filters.hiddenZones.includes(x)) ?? UNZONED;
      const [cr, cg, cb] = calc.pal.rgb(z);
      m.set(r.id, [cr, cg, cb, 0.7]);
    }
    onColors(m);
  }, [calc, s, onColors]);
  useEffect(() => () => onColors(null), [onColors]);
}

// "Show only these in 3D": isolate the filtered spaces, follow the filters, release when switched off.
export function useOnly3d(calc: Calc | null, s: Settings | null, isolate: (ids: number[] | null) => void) {
  const was = useRef(false);
  const key = calc && s?.only3d ? calc.rows.map((r) => r.id).join(",") : "";
  useEffect(() => {
    if (!calc || !s) return;
    if (s.only3d) {
      isolate(calc.rows.map((r) => r.id));
      was.current = true;
    } else if (was.current) {
      isolate(null);
      was.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, s?.only3d, isolate]);
  useEffect(
    () => () => {
      if (was.current) isolate(null);
    },
    [isolate],
  );
}

export const fmt = (u: Unit) => ({
  A: (v: number) => `${num(v * AREA_K[u])} ${AU[u]}`,
  A0: (v: number) => `${num(v * AREA_K[u], 0)} ${AU[u]}`,
  V: (v: number) => `${num(v * VOL_K[u], 0)} ${VU[u]}`,
  a: (v: number) => num(v * AREA_K[u]),
});
const pct = (a: number, b: number, d = 1) => (b > 0 ? `${num((a / b) * 100, d)}%` : "–");
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// ---------- Hover tooltip ----------
export function useTip() {
  const [t, setT] = useState<{ x: number; y: number; c: ReactNode } | null>(null);
  const bind = (c: ReactNode) => ({
    onMouseMove: (e: MouseEvent) => setT({ x: e.clientX, y: e.clientY, c }),
    onMouseLeave: () => setT(null),
  });
  const node = t ? (
    <div className="st-tip" style={{ left: Math.min(t.x + 14, window.innerWidth - 240), top: t.y + 14 }}>
      {t.c}
    </div>
  ) : null;
  return { bind, node };
}
type Tip = ReturnType<typeof useTip>;

// ---------- Filters ----------
export function FilterBar({
  data,
  s,
  calc,
  patch,
  patchF,
}: {
  data: StatsData;
  s: Settings;
  calc: Calc;
  patch: (p: Partial<Settings>) => void;
  patchF: (p: Partial<Filters>) => void;
}) {
  const f = s.filters;
  const F = fmt(s.unit);
  return (
    <div className="st-filters">
      <div className="st-chips" role="group" aria-label="Storeys">
        <button className={`st-chip ${f.storeys.length === 0 ? "on" : ""}`} onClick={() => patchF({ storeys: [] })}>
          All levels
        </button>
        {data.storeys.map((st) => (
          <button
            key={st.name}
            className={`st-chip ${f.storeys.includes(st.name) ? "on" : ""}`}
            title="Tap several to combine"
            onClick={() => patchF({ storeys: toggle(f.storeys, st.name) })}
          >
            {st.name}
          </button>
        ))}
      </div>
      <div className="st-line">
        {data.schemes.length > 0 && (
          <label className="st-field">
            Group by
            <select className="st-sel" value={f.scheme} onChange={(e) => patchF({ scheme: e.target.value, hiddenZones: [] })}>
              {data.schemes.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="st-seg" role="group" aria-label="Area basis">
          {(["net", "gross"] as Basis[]).map((b) => (
            <button key={b} className={f.basis === b ? "on" : ""} onClick={() => patchF({ basis: b })}>
              {b === "net" ? "Net" : "Gross"}
            </button>
          ))}
        </div>
        <div className="st-seg" role="group" aria-label="Units">
          {(["m", "ft"] as Unit[]).map((u) => (
            <button key={u} className={s.unit === u ? "on" : ""} onClick={() => patch({ unit: u })}>
              {AU[u]}
            </button>
          ))}
        </div>
        <label className="st-check" title="Include spaces with Status = DEMOLISH">
          <input type="checkbox" checked={f.demolished} onChange={(e) => patchF({ demolished: e.target.checked })} />
          Demolished
        </label>
      </div>
      <div className="st-line st-total-line">
        <div className="st-total">
          <b>{calc.rows.length}</b> spaces · <b>{F.A(calc.total.area)}</b> · {F.V(calc.total.volume)}
          {calc.rows.some((r) => r.estimated) && <span title="Some spaces have no quantities: estimated from their box"> · ≈ some estimated</span>}
        </div>
        <button
          className={`st-toggle ${s.only3d ? "on" : ""}`}
          role="switch"
          aria-checked={s.only3d}
          title="Hide everything in the 3D view except the spaces in these filters"
          onClick={() => patch({ only3d: !s.only3d })}
        >
          <span className="st-knob" />
          Only these in 3D
        </button>
        <button
          className={`st-toggle ${s.colour ? "on" : ""}`}
          role="switch"
          aria-checked={s.colour}
          title="Colour spaces by zone in the 3D view"
          onClick={() => patch({ colour: !s.colour })}
        >
          <span className="st-knob" />
          Zone colours
        </button>
      </div>
    </div>
  );
}

// ---------- Headline tiles ----------
function Gauge({ v, limit }: { v: number; limit: number }) {
  const max = Number.isFinite(limit) && limit > 0 ? Math.max(limit, v) * 1.1 : Math.max(v, 1) * 1.25;
  return (
    <span className="st-gauge" aria-hidden>
      <span style={{ width: `${Math.min(100, (v / max) * 100)}%` }} className={Number.isFinite(limit) && v > limit ? "over" : ""} />
      {Number.isFinite(limit) && limit > 0 && <i style={{ left: `${(limit / max) * 100}%` }} />}
    </span>
  );
}
function Tile({ label, value, sub, children, tone }: { label: string; value: string; sub?: ReactNode; children?: ReactNode; tone?: "bad" | "good" }) {
  return (
    <div className={`st-tile ${tone ?? ""}`}>
      <span className="st-tile-l">{label}</span>
      <b className="st-tile-v">{value}</b>
      {children}
      {sub && <small>{sub}</small>}
    </div>
  );
}
export function Tiles({ s, calc }: { s: Settings; calc: Calc }) {
  const F = fmt(s.unit);
  const B = calc.building;
  const covLim = val(s.limits.coverage);
  const farLim = val(s.limits.far);
  const status = (v: number, lim: number) => (!Number.isFinite(lim) || !Number.isFinite(v) ? undefined : v > lim ? "bad" : "good");
  const flag = (v: number, lim: number, unit = "") => {
    if (!Number.isFinite(lim) || !Number.isFinite(v)) return null;
    const l = `${num(lim, Number.isInteger(lim) ? 0 : 2)}${unit}`;
    return v > lim ? <span className="st-flag bad">▲ over {l} limit</span> : <span className="st-flag good">✓ within {l}</span>;
  };
  const units = B.parkingUnits || B.parkingEstimate;
  return (
    <div className="st-tiles">
      <Tile label="Built-up area" value={F.A0(B.bua.area)} sub={`${B.byStorey.reduce((t, x) => t + x.count, 0)} spaces on ${B.byStorey.filter((x) => x.count).length} levels`} />
      <Tile label="Site area" value={Number.isFinite(B.siteArea) ? F.A0(B.siteArea) : "–"} sub={Number.isFinite(B.siteArea) ? `${num(B.siteArea / 40.4686, 2)} cents · ${num(B.siteArea / 4046.86, 3)} acre` : "Enter it in Site & limits"} />
      <Tile label="Ground coverage" value={Number.isFinite(B.coverage) ? `${num(B.coverage)}%` : "–"} tone={status(B.coverage, covLim)} sub={<>{s.coverageStorey}: {F.A0(B.footprint)} {flag(B.coverage, covLim, "%")}</>}>
        {Number.isFinite(B.coverage) && <Gauge v={B.coverage} limit={covLim} />}
      </Tile>
      <Tile label="FAR / FSI" value={Number.isFinite(B.far) ? num(B.far, 2) : "–"} tone={status(B.far, farLim)} sub={<>Built-up ÷ site {flag(B.far, farLim)}</>}>
        {Number.isFinite(B.far) && <Gauge v={B.far} limit={farLim} />}
      </Tile>
      <Tile label="Open area" value={Number.isFinite(B.siteArea) ? F.A0(B.siteArea - B.footprint) : "–"} sub={Number.isFinite(B.siteArea) ? `${pct(B.siteArea - B.footprint, B.siteArea)} of site` : undefined} />
      <Tile label="Car parking" value={Number.isFinite(units) ? `${units} cars` : "–"} sub={B.parkingUnits ? `${B.parkingUnits} counted in bays · ${F.A0(B.parkingArea)}` : `≈ ${F.A0(B.parkingArea)} ÷ ${s.ecs} m²`} />
      <Tile label="Building volume" value={F.V(B.bua.volume)} />
      <Tile label="External works" value={F.A0(B.extArea)} sub="Driveways, paths on site" />
    </div>
  );
}

export function SiteForm({ data, s, calc, patch, patchL }: { data: StatsData; s: Settings; calc: Calc; patch: (p: Partial<Settings>) => void; patchL: (p: Partial<Settings["limits"]>) => void }) {
  return (
    <div className="st-form">
      <label>
        Site area ({AU[s.unit]})
        <input
          className="st-in"
          inputMode="decimal"
          placeholder={data.site.area ? `${num(data.site.area * AREA_K[s.unit])} (model)` : "Plot area"}
          value={s.siteArea}
          onChange={(e) => patch({ siteArea: e.target.value })}
        />
      </label>
      <label>
        Coverage from
        <select className="st-sel" value={s.coverageStorey} onChange={(e) => patch({ coverageStorey: e.target.value })}>
          {calc.building.byStorey.map((x) => (
            <option key={x.name}>{x.name}</option>
          ))}
        </select>
      </label>
      <label>
        Max coverage %
        <input className="st-in" inputMode="decimal" placeholder="e.g. 65" value={s.limits.coverage} onChange={(e) => patchL({ coverage: e.target.value })} />
      </label>
      <label>
        Max FAR
        <input className="st-in" inputMode="decimal" placeholder="e.g. 3.0" value={s.limits.far} onChange={(e) => patchL({ far: e.target.value })} />
      </label>
      <label>
        m² per car
        <input className="st-in" inputMode="decimal" value={s.ecs} onChange={(e) => patch({ ecs: e.target.value })} />
      </label>
    </div>
  );
}

// ---------- Charts ----------
// One 100% bar: share of the filtered area per zone.
export function ShareBar({ s, calc, tip }: { s: Settings; calc: Calc; tip: Tip }) {
  const F = fmt(s.unit);
  const t = calc.zoneLines.reduce((a, l) => a + l.area, 0) || 1;
  return (
    <div className="st-share">
      {calc.zoneLines.map((l) => (
        <span
          key={l.key}
          style={{ flexGrow: l.area / t, background: l.color }}
          {...tip.bind(
            <>
              <b>{l.key}</b>
              <br />
              {F.A(l.area)} · {pct(l.area, t)}
            </>,
          )}
        />
      ))}
    </div>
  );
}

export function Legend({ calc, keys }: { calc: Calc; keys: string[] }) {
  const seen = new Set<string>();
  const items: { label: string; color: string }[] = [];
  for (const k of keys) {
    const label = calc.pal.legend(k);
    if (seen.has(label)) continue;
    seen.add(label);
    items.push({ label, color: label === OTHER ? OTHER_COLOR : calc.pal.color(k) });
  }
  return (
    <div className="st-legend">
      {items.map((i) => (
        <span key={i.label}>
          <i style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

export function ZoneBars({ s, calc, onShow, patchF, tip }: { s: Settings; calc: Calc; onShow: ShowFn; patchF: (p: Partial<Filters>) => void; tip: Tip }) {
  const F = fmt(s.unit);
  const max = Math.max(...calc.zoneLines.map((l) => l.area), 1);
  const hidden = s.filters.hiddenZones;
  return (
    <div className="st-bars">
      {calc.zoneLines.map((l) => (
        <div className="st-bar-row" key={l.key}>
          <button className="st-name" title="Highlight in the model" onClick={() => onShow(l.ids, false)}>
            <i style={{ background: l.color }} />
            {l.key}
          </button>
          <div
            className="st-bar"
            {...tip.bind(
              <>
                <b>{l.key}</b>
                <br />
                {l.count} spaces · {F.A(l.area)}
                <br />
                {pct(l.area, calc.total.area)} of filtered · {F.V(l.volume)}
              </>,
            )}
          >
            <span style={{ width: `${(l.area / max) * 100}%`, background: l.color }} />
            <em>{F.a(l.area)}</em>
          </div>
          <span className="st-pct">{pct(l.area, calc.total.area, 0)}</span>
          <button className="st-icon" title="Isolate these spaces" onClick={() => onShow(l.ids, true)}>
            ◎
          </button>
          <button className="st-icon" title="Leave out of the totals" onClick={() => patchF({ hiddenZones: [...hidden, l.key] })}>
            ✕
          </button>
        </div>
      ))}
      {hidden.length > 0 && (
        <div className="st-chips">
          <small>Left out:</small>
          {hidden.map((z) => (
            <button key={z} className="st-chip" onClick={() => patchF({ hiddenZones: hidden.filter((x) => x !== z) })}>
              {z} +
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Storeys as stacked bars by zone.
export function StoreyStack({ s, calc, onShow, tip }: { s: Settings; calc: Calc; onShow: ShowFn; tip: Tip }) {
  const F = fmt(s.unit);
  const max = Math.max(...calc.storeyLines.map((l) => l.area), 1);
  return (
    <>
      <div className="st-bars">
        {calc.storeyLines.map((st) => (
          <div className="st-bar-row" key={st.name}>
            <button className="st-name" title="Highlight this level" onClick={() => onShow(st.ids, false)}>
              {st.name}
            </button>
            <div className="st-bar stack">
              <span className="st-stack" style={{ width: `${(st.area / max) * 100}%` }}>
                {st.parts.map((p) => (
                  <span
                    key={p.key}
                    style={{ flexGrow: p.area, background: p.color }}
                    onClick={() => onShow(p.ids, false)}
                    {...tip.bind(
                      <>
                        <b>
                          {st.name} · {p.key}
                        </b>
                        <br />
                        {p.count} spaces · {F.A(p.area)} · {pct(p.area, st.area)}
                      </>,
                    )}
                  />
                ))}
              </span>
              <em>{F.a(st.area)}</em>
            </div>
            <span className="st-pct">{st.count}</span>
            <button className="st-icon" title="Isolate this level" onClick={() => onShow(st.ids, true)}>
              ◎
            </button>
          </div>
        ))}
      </div>
      <Legend calc={calc} keys={calc.zoneLines.map((l) => l.key)} />
    </>
  );
}

// ---------- Tables ----------
export function StoreyTable({ s, calc, onShow }: { s: Settings; calc: Calc; onShow: ShowFn }) {
  const F = fmt(s.unit);
  const B = calc.building;
  return (
    <div className="st-x"><table className="st-table st-levels">
      <thead>
        <tr>
          <th>Level</th>
          <th className="r">Spaces</th>
          <th className="r">Area</th>
          <th className="r">%</th>
          <th className="r">Volume</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {B.byStorey.map((x) => (
          <tr key={x.name}>
            <td>
              <button className="st-link" onClick={() => onShow(x.ids, false)}>
                {x.name}
              </button>
            </td>
            <td className="r">{x.count}</td>
            <td className="r">{F.A(x.area)}</td>
            <td className="r">{pct(x.area, B.bua.area)}</td>
            <td className="r">{F.V(x.volume)}</td>
            <td className="r">
              <button className="st-icon" title="Isolate" onClick={() => onShow(x.ids, true)}>
                ◎
              </button>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>Built-up</td>
          <td className="r">{B.byStorey.reduce((t, x) => t + x.count, 0)}</td>
          <td className="r">{F.A(B.bua.area)}</td>
          <td />
          <td className="r">{F.V(B.bua.volume)}</td>
          <td />
        </tr>
      </tfoot>
    </table></div>
  );
}

type SortKey = "name" | "storey" | "zone" | "area" | "volume" | "rate" | "cost";
export function SpaceTable({ data, s, calc, onShow, fileName, showCost }: { data: StatsData; s: Settings; calc: Calc; onShow: ShowFn; fileName: string; showCost?: boolean }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; up: boolean }>({ k: "area", up: false });
  const [picked, setPicked] = useState<number | null>(null);
  const f = s.filters;
  const order = data.storeys.map((x) => x.name);
  const costs = calc.cost.spaces;
  const withCost = !!showCost && calc.cost.hasRate;
  const ru = s.cost.rateUnit;
  const rateOf = (r: SpaceRow) => (costs.get(r.id)?.rate ?? NaN) / AREA_K[ru]; // per rate unit
  const rows = useMemo(() => {
    const q = query.toLowerCase();
    const g = (r: SpaceRow) =>
      sort.k === "area" ? areaOf(r, f.basis) : sort.k === "volume" ? volOf(r, f.basis) : sort.k === "storey" ? order.indexOf(r.storey) : sort.k === "zone" ? zonesOf(r, f.scheme)[0] : sort.k === "rate" || sort.k === "cost" ? costs.get(r.id)?.[sort.k] ?? -1 : r.name;
    return calc.rows
      .filter((r) => !q || `${r.name} ${r.longName} ${r.storey} ${zonesOf(r, f.scheme).join(" ")}`.toLowerCase().includes(q))
      .sort((p, q2) => {
        const a = g(p), b = g(q2);
        const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true });
        return sort.up ? c : -c;
      });
  }, [calc.rows, costs, query, sort, f.basis, f.scheme, order]);
  const th = (k: SortKey, label: string, right = false) => (
    <th className={right ? "r" : ""} onClick={() => setSort({ k, up: sort.k === k ? !sort.up : !right })}>
      {label}
      {sort.k === k ? (sort.up ? " ▲" : " ▼") : ""}
    </th>
  );
  const pick = (r: SpaceRow, iso: boolean) => {
    setPicked(r.id);
    onShow([r.id], iso);
  };
  return (
    <>
      <div className="st-line">
        <input className="st-in grow" placeholder="Find a space, zone or level" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button
          className="st-btn"
          onClick={() =>
            downloadCsv(`${fileName.replace(/\.ifc$/i, "")} spaces.csv`, [
              ["Space", "Long name", "Level", f.scheme || "Zone", "Type", `Area (${AU[s.unit]})`, `Volume (${VU[s.unit]})`, "Height (m)", ...(withCost ? [`Rate (${s.cost.currency}/${AU[ru]})`, `Cost (${s.cost.currency})`] : [])],
              ...rows.map((r) => [r.name, r.longName, r.storey, zonesOf(r, f.scheme).join("; "), r.predefined, areaOf(r, f.basis) * AREA_K[s.unit], volOf(r, f.basis) * VOL_K[s.unit], r.height, ...(withCost ? (costs.has(r.id) ? [rateOf(r), costs.get(r.id)!.cost] : ["", ""]) : [])]),
            ])
          }
        >
          CSV
        </button>
      </div>
      <div className="st-scroll">
        <table className={`st-table st-spaces ${withCost ? "cost" : ""}`}>
          <thead>
            <tr>
              {th("name", "Space")}
              {th("storey", "Level")}
              {th("zone", "Zone")}
              {th("area", AU[s.unit], true)}
              {th("volume", VU[s.unit], true)}
              {withCost && th("rate", `${s.cost.currency}/${AU[ru]}`, true)}
              {withCost && th("cost", "Cost", true)}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const z = zonesOf(r, f.scheme);
              return (
                <tr key={r.id} className={`st-click ${picked === r.id ? "picked" : ""}`} onClick={() => pick(r, false)}>
                  <td title={r.longName || r.name}>
                    {r.name}
                    {r.estimated ? " ≈" : ""}
                    {r.demolished ? " ✕" : ""}
                    <small className="st-sub">
                      {r.storey} · {z.join(", ")}
                      {withCost && Number.isFinite(rateOf(r)) ? ` · ${s.cost.currency}${num(rateOf(r), 0)}/${AU[ru]}` : ""}
                    </small>
                  </td>
                  <td>{r.storey}</td>
                  <td>
                    <i className="st-sw" style={{ background: calc.pal.color(z[0]) }} />
                    {z.join(", ")}
                  </td>
                  <td className="r">{num(areaOf(r, f.basis) * AREA_K[s.unit])}</td>
                  <td className="r">{num(volOf(r, f.basis) * VOL_K[s.unit], 0)}</td>
                  {withCost && <td className="r">{num(rateOf(r), 0)}</td>}
                  {withCost && <td className="r">{costs.has(r.id) ? money(costs.get(r.id)!.cost, s.cost.currency) : "–"}</td>}
                  <td className="r">
                    <button
                      className="st-icon"
                      title="Isolate"
                      onClick={(e) => {
                        e.stopPropagation();
                        pick(r, true);
                      }}
                    >
                      ◎
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function ZoneTable({ s, calc, fileName }: { s: Settings; calc: Calc; fileName: string }) {
  const F = fmt(s.unit);
  return (
    <>
      <div className="st-x"><table className="st-table st-levels">
        <thead>
          <tr>
            <th>{s.filters.scheme || "Zone"}</th>
            <th className="r">Spaces</th>
            <th className="r">Area</th>
            <th className="r">%</th>
            <th className="r">Volume</th>
          </tr>
        </thead>
        <tbody>
          {calc.zoneLines.map((l) => (
            <tr key={l.key}>
              <td>
                <i className="st-sw" style={{ background: l.color }} />
                {l.key}
              </td>
              <td className="r">{l.count}</td>
              <td className="r">{F.A(l.area)}</td>
              <td className="r">{pct(l.area, calc.total.area)}</td>
              <td className="r">{F.V(l.volume)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td className="r">{calc.rows.length}</td>
            <td className="r">{F.A(calc.total.area)}</td>
            <td />
            <td className="r">{F.V(calc.total.volume)}</td>
          </tr>
        </tfoot>
      </table></div>
      <div className="st-line end">
        {calc.zoneLines.reduce((t, l) => t + l.area, 0) > calc.total.area + 0.01 && (
          <small className="st-note">Some spaces sit in two zones of this scheme, so rows add up to more than the total.</small>
        )}
        <button
          className="st-btn"
          onClick={() =>
            downloadCsv(`${fileName.replace(/\.ifc$/i, "")} zones.csv`, [
              ["Zone", "Spaces", `Area (${AU[s.unit]})`, "%", `Volume (${VU[s.unit]})`],
              ...calc.zoneLines.map((l) => [l.key, l.count, l.area * AREA_K[s.unit], (l.area / (calc.total.area || 1)) * 100, l.volume * VOL_K[s.unit]]),
            ])
          }
        >
          CSV
        </button>
      </div>
    </>
  );
}

// ---------- Cost ----------
export function CostBlock({ s, calc, patchC, tip }: { s: Settings; calc: Calc; patchC: (p: Partial<Settings["cost"]>) => void; tip: Tip }) {
  const F = fmt(s.unit);
  const c = s.cost;
  const C = calc.cost;
  const ru = c.rateUnit === "ft" ? "ft²" : "m²";
  const perUnit = (v: number) => (c.rateUnit === "ft" ? v / AREA_K.ft : v); // per m² → per rate unit
  const maxCost = Math.max(...C.lines.map((l) => l.cost), 1);
  return (
    <div className="st-cost">
      <div className="st-form">
        <label>
          Default rate ({c.currency}/{ru})
          <span className="st-rate">
            <input className="st-in cur" value={c.currency} aria-label="Currency" onChange={(e) => patchC({ currency: e.target.value })} />
            <input className="st-in" inputMode="decimal" placeholder="e.g. 2500" value={c.rate} onChange={(e) => patchC({ rate: e.target.value })} />
          </span>
        </label>
        <label>
          Rate per
          <div className="st-seg">
            {(["ft", "m"] as Unit[]).map((u) => (
              <button key={u} className={c.rateUnit === u ? "on" : ""} onClick={() => patchC({ rateUnit: u })}>
                {u === "ft" ? "sq.ft" : "sq.m"}
              </button>
            ))}
          </div>
        </label>
        <label className="wide" title="Added to the space area for walls, columns, shafts and circulation not modelled as spaces. Not applied to site spaces.">
          + Walls &amp; circulation %
          <span className="st-rate">
            <input className="st-in" inputMode="decimal" value={c.grossUp} onChange={(e) => patchC({ grossUp: e.target.value })} />
            {[0, 10, 15, 20].map((p) => (
              <button key={p} className={`st-mini ${val(c.grossUp) === p ? "on" : ""}`} onClick={() => patchC({ grossUp: String(p) })}>
                {p}
              </button>
            ))}
          </span>
        </label>
        <label title="Contingency, GST, fees">
          + Extras %
          <input className="st-in" inputMode="decimal" value={c.extra} onChange={(e) => patchC({ extra: e.target.value })} />
        </label>
      </div>

      {C.inModel > 0 && (
        <div className="st-line">
          <label className="st-check" title="MF_SpaceCost.RatePerSqFt on each IfcSpace, set in Bonsai">
            <input type="checkbox" checked={c.modelRates} onChange={(e) => patchC({ modelRates: e.target.checked })} />
            Use the rates in the model ({C.inModel} of {calc.rows.length} spaces)
          </label>
          {c.modelRates && Object.values(c.zoneRates).some((v) => Number.isFinite(val(v))) && (
            <button className="st-btn" title="Rates typed below replace the ones in the model" onClick={() => patchC({ zoneRates: {} })}>
              Clear typed rates
            </button>
          )}
        </div>
      )}

      <div className="st-crows">
        <div className="st-crow head">
          <span>{s.filters.scheme || "Zone"}</span>
          <span className="r">Area{C.gross > 1 ? ` +${num((C.gross - 1) * 100, 0)}%` : ""}</span>
          <span className="r">Rate/{ru}</span>
          <span>Cost</span>
        </div>
        {C.lines.map((l) => (
          <div className="st-crow" key={l.zone}>
            <span className="st-cname">
              <i className="st-sw" style={{ background: l.color }} />
              {l.zone}
              {l.external && <small> · site</small>}
            </span>
            <span className="r st-carea">
              {F.a(l.costArea)} <small>{AU[s.unit]}</small>
            </span>
            <span className="r">
              <input
                className="st-in zr"
                inputMode="decimal"
                aria-label={`Rate for ${l.zone}`}
                placeholder={Number.isFinite(l.rate) ? num(perUnit(l.rate), 0) : c.rate || "rate"}
                value={c.zoneRates[l.zone] ?? ""}
                onChange={(e) => patchC({ zoneRates: { ...c.zoneRates, [l.zone]: e.target.value } })}
              />
            </span>
            <span
              className="st-ccost"
              {...tip.bind(<>{l.zone}: {money(l.cost, c.currency)}{Number.isFinite(l.rate) ? ` at ${c.currency}${num(perUnit(l.rate), 0)}/${ru}` : " (no rate)"}</>)}
            >
              <span className="st-bar">
                <span style={{ width: `${(l.cost / maxCost) * 100}%`, background: l.color }} />
                <em>{l.cost ? money(l.cost, c.currency) : "–"}</em>
              </span>
            </span>
          </div>
        ))}
      </div>

      <div className="st-tiles">
        <Tile label="Area costed" value={F.A0(C.costArea)} sub={C.gross > 1 ? `incl. ${num((C.gross - 1) * 100, 0)}% walls & circulation` : `${calc.b} space area`} />
        <Tile label="Base cost" value={money(C.base, c.currency)} />
        <Tile label={`Total incl. ${c.extra || 0}% extras`} value={money(C.total, c.currency)} tone={C.total ? "good" : undefined} />
        <Tile label={`Average per ${AU[s.unit]}`} value={C.costArea > 0 ? money(C.total / (C.costArea * AREA_K[s.unit]), c.currency) : "–"} />
      </div>
      {!C.hasRate && <small className="st-note">Enter a default rate, or a rate for each zone. Set a zone to 0 to leave it out.</small>}
      {C.hasRate && C.unrated > 0 && <small className="st-note">{C.unrated} spaces have no rate and are not in the cost.</small>}
      <small className="st-note">Rough order of cost only. Uses the current level and zone filters.</small>
    </div>
  );
}
