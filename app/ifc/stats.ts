// Space statistics straight from the IFC text: storeys, zones (grouped by zone ObjectType = scheme),
// floor areas and volumes from Qto_SpaceBaseQuantities, site area, parking and building totals.
// Areas are kept in m² and volumes in m³ here; the panel converts for display.
import { argsOf, list, ref } from "./drawing";
import type { Model } from "./drawing";
import { str } from "./selector";
import type { Box } from "./ifc-utils";

export const SITE = "Site";
export const UNZONED = "Unzoned";
// Cost rate of a space, set in Bonsai: property set and property (₹ or other currency per sq.ft).
export const RATE_SET = "MF_SpaceCost";
export const RATE_PROP = "RatePerSqFt";
export const NO_SCHEME = "Zones"; // zones without an ObjectType

export type SpaceRow = {
  id: number;
  name: string;
  longName: string;
  storey: string; // storey name, or SITE
  storeyId: number; // -1 on site
  predefined: string; // SPACE, PARKING, EXTERNAL, ...
  external: boolean; // on site or PredefinedType EXTERNAL: not built-up area
  parking: boolean;
  netArea: number;
  grossArea: number;
  netVolume: number;
  grossVolume: number;
  height: number;
  zones: Record<string, string[]>; // scheme -> zone names
  demolished: boolean;
  rate: number; // cost per m² from the model (MF_SpaceCost.RatePerSqFt), NaN when it has none
  estimated: boolean; // area or volume taken from the bounding box, not from quantities
};
export type StoreyRow = { id: number; name: string; elevation: number };
export type StatsData = {
  spaces: SpaceRow[];
  storeys: StoreyRow[]; // low to high, SITE last
  schemes: string[];
  zonesByScheme: Record<string, string[]>;
  site: { area: number | null; source: string };
  vehicles: number;
  parkedVehicles: number; // vehicles standing inside PARKING spaces
};

const parseNum = (s?: string): number => {
  const m = s?.match(/-?\d+(?:\.\d*)?(?:E[-+]?\d+)?/i);
  return m ? Number(m[0]) : NaN;
};
const PREFIX: Record<string, number> = { MILLI: 1e-3, CENTI: 1e-2, DECI: 1e-1, KILO: 1e3 };

// Project area / volume unit → m² / m³.
function unitScale(m: Model, kind: "AREAUNIT" | "VOLUMEUNIT") {
  const pow = kind === "AREAUNIT" ? 2 : 3;
  let si = 1;
  for (const e of m.ents.values()) {
    if (!e.args.includes(`.${kind}.`)) continue;
    if (e.type === "IFCCONVERSIONBASEDUNIT") {
      if (/FOOT|FEET/i.test(e.args)) return 0.3048 ** pow;
      if (/INCH/i.test(e.args)) return 0.0254 ** pow;
    }
    if (e.type === "IFCSIUNIT") {
      const p = e.args.match(/\.(MILLI|CENTI|DECI|KILO)\./)?.[1];
      si = p ? PREFIX[p] ** pow : 1;
    }
  }
  return si;
}

export function readStats(
  m: Model,
  boxOf: (id: number) => Box | null,
  demolishedIds: Set<number>,
): StatsData {
  const parent = new Map<number, number>();
  const psets = new Map<number, number[]>();
  const groupMembers = new Map<number, number[]>();
  const push = (map: Map<number, number[]>, k: number, v: number) => {
    const a = map.get(k);
    if (a) a.push(v);
    else map.set(k, [v]);
  };
  const refs = (s?: string) => (s?.startsWith("(") ? list(s).map(ref) : [ref(s)]);

  m.ents.forEach((e, id) => {
    if (!e.type.startsWith("IFCREL")) return;
    const a = argsOf(m, id);
    if (e.type === "IFCRELAGGREGATES") refs(a[5]).forEach((c) => parent.set(c, ref(a[4])));
    else if (e.type === "IFCRELCONTAINEDINSPATIALSTRUCTURE") refs(a[4]).forEach((c) => parent.set(c, ref(a[5])));
    else if (e.type === "IFCRELDEFINESBYPROPERTIES") refs(a[4]).forEach((o) => push(psets, o, ref(a[5])));
    else if (e.type === "IFCRELASSIGNSTOGROUP") refs(a[4]).forEach((o) => push(groupMembers, ref(a[6]), o));
  });
  const typeOf = (id: number) => m.ents.get(id)?.type ?? "";

  const areaK = unitScale(m, "AREAUNIT");
  const volK = unitScale(m, "VOLUMEUNIT");

  // Quantities and single-value properties of one element, by set name.
  const qtys = (id: number) => {
    const out = new Map<string, Map<string, number>>();
    for (const ps of psets.get(id) ?? []) {
      const t = typeOf(ps);
      const a = argsOf(m, ps);
      const set = str(a[2]);
      const items = t === "IFCELEMENTQUANTITY" ? a[5] : t === "IFCPROPERTYSET" ? a[4] : undefined;
      if (!items?.startsWith("(")) continue;
      const vals = out.get(set) ?? new Map<string, number>();
      for (const it of list(items)) {
        const q = m.ents.get(ref(it));
        if (!q) continue;
        const b = argsOf(m, ref(it));
        const v = q.type.startsWith("IFCQUANTITY") ? parseNum(b[3]) : q.type === "IFCPROPERTYSINGLEVALUE" ? parseNum(b[2]) : NaN;
        if (Number.isFinite(v)) vals.set(str(b[0]), v);
      }
      out.set(set, vals);
    }
    return out;
  };
  const pick = (q: Map<string, Map<string, number>>, names: string[], prefer = "Qto_SpaceBaseQuantities") => {
    for (const n of names) {
      const v = q.get(prefer)?.get(n);
      if (v !== undefined) return v;
    }
    for (const set of q.values()) for (const n of names) if (set.has(n)) return set.get(n)!;
    return NaN;
  };

  // Storeys
  const storeys: StoreyRow[] = [];
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCBUILDINGSTOREY") return;
    const a = argsOf(m, id);
    const el = parseNum(a[9]);
    storeys.push({ id, name: str(a[2]) || `Storey #${id}`, elevation: Number.isFinite(el) ? el * m.unit : NaN });
  });

  // Zones: every zone, its scheme, and the spaces in it (nested zones included).
  const zoneInfo = new Map<number, { name: string; scheme: string }>();
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCZONE") return;
    const a = argsOf(m, id);
    zoneInfo.set(id, { name: str(a[2]) || `Zone #${id}`, scheme: str(a[4]).trim() || NO_SCHEME });
  });
  const spaceZones = new Map<number, Record<string, string[]>>();
  const zonesByScheme: Record<string, string[]> = {};
  const collect = (z: number, seen: Set<number>, out: Set<number>) => {
    if (seen.has(z)) return;
    seen.add(z);
    for (const o of groupMembers.get(z) ?? []) {
      if (typeOf(o) === "IFCSPACE") out.add(o);
      else if (typeOf(o) === "IFCZONE") collect(o, seen, out);
    }
  };
  zoneInfo.forEach(({ name, scheme }, z) => {
    const names = (zonesByScheme[scheme] ??= []);
    if (!names.includes(name)) names.push(name);
    const sp = new Set<number>();
    collect(z, new Set(), sp);
    sp.forEach((s) => {
      const rec = spaceZones.get(s) ?? {};
      const l = (rec[scheme] ??= []);
      if (!l.includes(name)) l.push(name);
      spaceZones.set(s, rec);
    });
  });
  Object.values(zonesByScheme).forEach((l) => l.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
  const schemes = Object.keys(zonesByScheme).sort((a, b) =>
    a === "Function" ? -1 : b === "Function" ? 1 : a.localeCompare(b),
  );

  // Spaces
  const storeyOf = (id: number) => {
    for (let p = parent.get(id), guard = 0; p !== undefined && guard < 20; p = parent.get(p), guard++) {
      const t = typeOf(p);
      if (t === "IFCBUILDINGSTOREY") return p;
      if (t === "IFCSITE" || t === "IFCBUILDING") return -1;
    }
    return -1;
  };
  const storeyName = new Map(storeys.map((s) => [s.id, s.name]));
  const spaces: SpaceRow[] = [];
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCSPACE") return;
    const a = argsOf(m, id);
    const q = qtys(id);
    const box = boxOf(id);
    const height = box ? box.max.y - box.min.y : NaN;
    let estimated = false;
    let net = pick(q, ["NetFloorArea"]);
    let gross = pick(q, ["GrossFloorArea"]);
    if (!Number.isFinite(net) && !Number.isFinite(gross) && box) {
      net = gross = ((box.max.x - box.min.x) * (box.max.z - box.min.z)) / areaK;
      estimated = true;
    }
    net = Number.isFinite(net) ? net * areaK : gross * areaK;
    gross = Number.isFinite(gross) ? gross * areaK : net;
    const h = Number.isFinite(pick(q, ["Height"])) ? pick(q, ["Height"]) * m.unit : height;
    let nv = pick(q, ["NetVolume"]);
    let gv = pick(q, ["GrossVolume"]);
    if (!Number.isFinite(nv) && !Number.isFinite(gv)) {
      nv = Number.isFinite(h) ? (net * h) / volK : 0;
      gv = Number.isFinite(h) ? (gross * h) / volK : 0;
      estimated ||= Number.isFinite(h);
    }
    nv = Number.isFinite(nv) ? nv * volK : gv * volK;
    gv = Number.isFinite(gv) ? gv * volK : nv;
    const sid = storeyOf(id);
    const predefined = (a[9] ?? "").replace(/\./g, "") || "NOTDEFINED";
    spaces.push({
      id,
      name: str(a[2]) || `Space #${id}`,
      longName: str(a[7]),
      storey: sid === -1 ? SITE : storeyName.get(sid) ?? SITE,
      storeyId: sid,
      predefined,
      external: sid === -1 || predefined === "EXTERNAL",
      parking: predefined === "PARKING",
      netArea: net || 0,
      grossArea: gross || 0,
      netVolume: nv || 0,
      grossVolume: gv || 0,
      height: Number.isFinite(h) ? h : 0,
      zones: spaceZones.get(id) ?? {},
      demolished: demolishedIds.has(id),
      rate: (q.get(RATE_SET)?.get(RATE_PROP) ?? NaN) * AREA_K.ft,
      estimated,
    });
  });

  // Storey order: by Elevation, else by the lowest space in it.
  const low = new Map<number, number>();
  spaces.forEach((s) => {
    const b = boxOf(s.id);
    if (b && s.storeyId !== -1) low.set(s.storeyId, Math.min(low.get(s.storeyId) ?? Infinity, b.min.y));
  });
  storeys.sort((p, q) => {
    const a = Number.isFinite(p.elevation) ? p.elevation : low.get(p.id) ?? 0;
    const b = Number.isFinite(q.elevation) ? q.elevation : low.get(q.id) ?? 0;
    return a - b;
  });
  if (spaces.some((s) => s.storeyId === -1)) storeys.push({ id: -1, name: SITE, elevation: NaN });

  // Site area: Qto_SiteBaseQuantities.GrossArea, else Pset_SiteCommon.TotalArea.
  let site: StatsData["site"] = { area: null, source: "" };
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCSITE" || site.area !== null) return;
    const q = qtys(id);
    const g = q.get("Qto_SiteBaseQuantities")?.get("GrossArea");
    const t = q.get("Pset_SiteCommon")?.get("TotalArea");
    if (g !== undefined) site = { area: g * areaK, source: "Qto_SiteBaseQuantities.GrossArea" };
    else if (t !== undefined) site = { area: t * areaK, source: "Pset_SiteCommon.TotalArea" };
  });

  // Parking units: vehicles whose centre stands inside a PARKING space (renderer is Y-up).
  const bays = spaces.filter((s) => s.parking && !s.demolished).map((s) => boxOf(s.id)).filter((b): b is Box => !!b);
  let vehicles = 0;
  let parkedVehicles = 0;
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCVEHICLE" || demolishedIds.has(id)) return;
    vehicles++;
    const b = boxOf(id);
    if (!b) return;
    const x = (b.min.x + b.max.x) / 2;
    const z = (b.min.z + b.max.z) / 2;
    const y = b.min.y;
    if (bays.some((p) => x >= p.min.x && x <= p.max.x && z >= p.min.z && z <= p.max.z && y >= p.min.y - 1 && y <= p.max.y))
      parkedVehicles++;
  });

  return { spaces, storeys, schemes, zonesByScheme, site, vehicles, parkedVehicles };
}

// ---------- Filtering and grouping (used by the panel) ----------
export type Basis = "net" | "gross";
export type Filters = {
  storeys: string[]; // empty = all
  scheme: string;
  hiddenZones: string[];
  basis: Basis;
  demolished: boolean;
};
export type Group = { key: string; count: number; area: number; volume: number; ids: number[] };

export const areaOf = (s: SpaceRow, b: Basis) => (b === "net" ? s.netArea : s.grossArea);
export const volOf = (s: SpaceRow, b: Basis) => (b === "net" ? s.netVolume : s.grossVolume);
export const zonesOf = (s: SpaceRow, scheme: string) => {
  const z = s.zones[scheme];
  return z && z.length ? z : [UNZONED];
};

export function filterSpaces(d: StatsData, f: Filters, ignoreZones = false) {
  const storeys = new Set(f.storeys);
  const hidden = new Set(f.hiddenZones);
  return d.spaces.filter(
    (s) =>
      (f.demolished || !s.demolished) &&
      (storeys.size === 0 || storeys.has(s.storey)) &&
      (ignoreZones || zonesOf(s, f.scheme).some((z) => !hidden.has(z))),
  );
}

export function groupSpaces(rows: SpaceRow[], keys: (s: SpaceRow) => string[], b: Basis): Group[] {
  const map = new Map<string, Group>();
  for (const s of rows)
    for (const k of keys(s)) {
      const g = map.get(k) ?? { key: k, count: 0, area: 0, volume: 0, ids: [] };
      g.count++;
      g.area += areaOf(s, b);
      g.volume += volOf(s, b);
      g.ids.push(s.id);
      map.set(k, g);
    }
  return [...map.values()];
}

export const sum = (rows: SpaceRow[], b: Basis) =>
  rows.reduce((t, s) => ({ area: t.area + areaOf(s, b), volume: t.volume + volOf(s, b) }), { area: 0, volume: 0 });


// ---------- Colours: 8 validated categorical slots (dark surface), the rest fold into "Other" ----------
export const SLOTS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const OTHER = "Other zones";
export const OTHER_COLOR = "#6b6b7a";
export const UNZONED_COLOR = "#9a9aa8";
const hex3 = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
export const HIGHLIGHT: [number, number, number, number] = [1, 0.86, 0.2, 0.95];

// Colour follows the zone, never its rank in the current filter: ranked once per scheme on the whole model.
export function zonePalette(d: StatsData, scheme: string, b: Basis) {
  const totals = groupSpaces(d.spaces.filter((s) => !s.demolished), (s) => zonesOf(s, scheme), b)
    .filter((g) => g.key !== UNZONED)
    .sort((p, q) => q.area - p.area || p.key.localeCompare(q.key));
  const color = new Map<string, string>();
  totals.forEach((g, i) => color.set(g.key, i < SLOTS.length ? SLOTS[i] : OTHER_COLOR));
  color.set(UNZONED, UNZONED_COLOR);
  return {
    color: (z: string) => color.get(z) ?? OTHER_COLOR,
    legend: (z: string) => (color.get(z) === OTHER_COLOR && z !== UNZONED ? OTHER : z),
    rgb: (z: string) => hex3(color.get(z) ?? OTHER_COLOR),
  };
}

// ---------- Settings shared by the viewer panel and the dashboard ----------
export type Unit = "m" | "ft";
export const AREA_K: Record<Unit, number> = { m: 1, ft: 10.7639104 };
export const VOL_K: Record<Unit, number> = { m: 1, ft: 35.3146667 };
export const AU: Record<Unit, string> = { m: "m²", ft: "ft²" };
export const VU: Record<Unit, string> = { m: "m³", ft: "ft³" };

export type Settings = {
  filters: Filters;
  unit: Unit;
  colour: boolean;
  only3d: boolean; // 3D shows only the filtered spaces
  siteArea: string; // display unit; "" = from the model
  coverageStorey: string;
  ecs: string; // m² per car incl. aisle
  limits: { coverage: string; far: string }; // permitted %, permitted FAR ("" = none)
  cost: {
    currency: string;
    rate: string; // default rate
    rateUnit: Unit;
    grossUp: string; // % added to net area for walls + circulation (not on site spaces)
    extra: string; // % on top: contingency, GST, fees
    zoneRates: Record<string, string>;
    modelRates: boolean; // use the rate stored in each space
  };
};

export function defaultSettings(d: StatsData): Settings {
  return {
    filters: { storeys: [], scheme: d.schemes[0] ?? "", hiddenZones: [], basis: "net", demolished: false },
    unit: "m",
    colour: false,
    only3d: false,
    siteArea: "",
    coverageStorey: d.storeys.find((s) => s.name !== SITE)?.name ?? "",
    ecs: "25",
    limits: { coverage: "", far: "" },
    cost: { currency: "₹", rate: "", rateUnit: "ft", grossUp: "0", extra: "0", zoneRates: {}, modelRates: true },
  };
}
export function mergeSettings(d: StatsData, saved: Partial<Settings>): Settings {
  const base = defaultSettings(d);
  const s: Settings = {
    ...base,
    ...saved,
    filters: { ...base.filters, ...saved.filters },
    limits: { ...base.limits, ...saved.limits },
    cost: { ...base.cost, ...saved.cost, zoneRates: { ...saved.cost?.zoneRates } },
  };
  if (!d.schemes.includes(s.filters.scheme)) s.filters.scheme = base.filters.scheme;
  if (!d.storeys.some((x) => x.name === s.coverageStorey)) s.coverageStorey = base.coverageStorey;
  s.filters.storeys = s.filters.storeys.filter((x) => d.storeys.some((y) => y.name === x));
  return s;
}

export const val = (s: string | undefined) => {
  const v = Number(String(s ?? "").replace(/,/g, ""));
  return String(s ?? "").trim() !== "" && Number.isFinite(v) ? v : NaN;
};

// ---------- Everything the panels show, in m² / m³ ----------
export type ZoneLine = Group & { color: string; label: string };
export type CostLine = { zone: string; color: string; area: number; costArea: number; ratedArea: number; rate: number; cost: number; external: boolean };

export function compute(d: StatsData, s: Settings) {
  const f = s.filters;
  const b = f.basis;
  const pal = zonePalette(d, f.scheme, b);
  const rows = filterSpaces(d, f);
  const visible = (r: SpaceRow) => zonesOf(r, f.scheme).filter((z) => !f.hiddenZones.includes(z));
  const firstZone = (r: SpaceRow) => visible(r)[0] ?? UNZONED;
  const total = sum(rows, b);
  const zoneLines: ZoneLine[] = groupSpaces(rows, visible, b)
    .sort((p, q) => q.area - p.area)
    .map((g) => ({ ...g, color: pal.color(g.key), label: g.key }));
  const allZones = [...(d.zonesByScheme[f.scheme] ?? []), UNZONED];

  // Storey × zone (filtered), for the stacked bars.
  const storeyNames = d.storeys.map((x) => x.name);
  const storeyLines = storeyNames
    .map((name) => {
      const rs = rows.filter((r) => r.storey === name);
      const parts = groupSpaces(rs, (r) => [firstZone(r)], b)
        .sort((p, q) => q.area - p.area)
        .map((g) => ({ ...g, color: pal.color(g.key) }));
      return { name, ...sum(rs, b), count: rs.length, ids: rs.map((r) => r.id), parts };
    })
    .filter((x) => x.count > 0);

  // Building figures: all storeys, zone filters ignored.
  const all = d.spaces.filter((r) => f.demolished || !r.demolished);
  const built = all.filter((r) => !r.external);
  const bua = sum(built, b);
  const byStorey = d.storeys
    .filter((st) => st.name !== SITE)
    .map((st) => {
      const rs = built.filter((r) => r.storey === st.name);
      return { name: st.name, ...sum(rs, b), count: rs.length, ids: rs.map((r) => r.id) };
    });
  const footprint = byStorey.find((x) => x.name === s.coverageStorey)?.area ?? 0;
  const siteIn = val(s.siteArea);
  const siteArea = Number.isFinite(siteIn) ? siteIn / AREA_K[s.unit] : d.site.area ?? NaN;
  const parking = all.filter((r) => r.parking);
  const parkingArea = sum(parking, b).area;
  const extArea = sum(all.filter((r) => r.external && !r.parking), b).area;
  const ecs = val(s.ecs);
  const coverage = siteArea > 0 ? (footprint / siteArea) * 100 : NaN;
  const far = siteArea > 0 ? bua.area / siteArea : NaN;

  // Cost: per zone (first visible zone of each space), net area grossed up for walls + circulation.
  // Rate of a space: typed for its zone, else the space's own rate from the model, else the default.
  const toM2 = s.cost.rateUnit === "ft" ? AREA_K.ft : 1; // rate per ft² → per m²
  const baseRate = val(s.cost.rate) * toM2;
  const gross = 1 + (Number.isFinite(val(s.cost.grossUp)) ? val(s.cost.grossUp) : 0) / 100;
  const extra = 1 + (Number.isFinite(val(s.cost.extra)) ? val(s.cost.extra) : 0) / 100;
  const costMap = new Map<string, CostLine>();
  const spaceCost = new Map<number, { rate: number; cost: number }>(); // per m², before extras
  let unrated = 0;
  for (const r of rows) {
    const z = firstZone(r);
    const zr = val(s.cost.zoneRates[z]) * toM2;
    const own = s.cost.modelRates ? r.rate : NaN;
    const rate = Number.isFinite(zr) ? zr : Number.isFinite(own) ? own : baseRate;
    const a = areaOf(r, b);
    const ca = r.external ? a : a * gross;
    const l = costMap.get(z) ?? { zone: z, color: pal.color(z), area: 0, costArea: 0, ratedArea: 0, rate: NaN, cost: 0, external: true };
    l.area += a;
    l.costArea += ca;
    if (Number.isFinite(rate)) {
      l.cost += ca * rate;
      l.ratedArea += ca;
      spaceCost.set(r.id, { rate, cost: ca * rate });
    } else unrated++;
    l.external &&= r.external;
    costMap.set(z, l);
  }
  // Spaces of one zone can have different rates: show the average.
  costMap.forEach((l) => (l.rate = l.ratedArea > 0 ? l.cost / l.ratedArea : NaN));
  const costLines = [...costMap.values()].sort((p, q) => q.cost - p.cost || q.area - p.area);
  const base = costLines.reduce((t, l) => t + l.cost, 0);
  const costArea = costLines.reduce((t, l) => t + l.costArea, 0);

  return {
    b, pal, rows, total, zoneLines, allZones, storeyLines,
    building: { bua, byStorey, footprint, siteArea, coverage, far, parkingArea, extArea, ecs,
      parkingUnits: d.parkedVehicles, parkingEstimate: ecs > 0 ? Math.floor(parkingArea / ecs) : NaN },
    cost: { lines: costLines, base, total: base * extra, costArea, extra, gross, hasRate: costLines.some((l) => Number.isFinite(l.rate)),
      spaces: spaceCost, unrated, inModel: rows.filter((r) => Number.isFinite(r.rate)).length },
  };
}
export type Calc = ReturnType<typeof compute>;

// ---------- Formatting ----------
export const num = (v: number, d = 1) =>
  Number.isFinite(v) ? v.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–";
export const compact = (v: number) =>
  !Number.isFinite(v) ? "–" : v >= 1e7 ? `${num(v / 1e7, 2)} Cr` : v >= 1e5 ? `${num(v / 1e5, 2)} L` : Math.round(v).toLocaleString("en-IN");
export const money = (v: number, cur: string) =>
  !Number.isFinite(v) ? "–" : cur === "₹" ? `₹${compact(v)}` : `${cur}${Math.round(v).toLocaleString("en-IN")}`;

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const text = rows
    .map((r) => r.map((c) => (typeof c === "number" ? String(Math.round(c * 100) / 100) : `"${c.replace(/"/g, '""')}"`)).join(","))
    .join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
