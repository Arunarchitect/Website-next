import type { StatsData } from "./stats";
import type { ElecOptions } from "./electrical";
import type { extractPropertiesOnDemand } from "@ifc-lite/parser";

// ---------- Types ----------
export type V3 = { x: number; y: number; z: number };
export type Box = { min: V3; max: V3 };
export type Mode = "orbit" | "pan" | "walk" | "fly";
export type LayerKey = "openings" | "spaces" | "types" | "demolished";
export type Panel = null | "views" | "layers" | "help" | "info" | "drawings" | "section" | "search" | "sun" | "stats" | "electrical";

export const VIEWS = [
  { id: "iso", label: "Isometric" },
  { id: "front", label: "Front" },
  { id: "back", label: "Back" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
  { id: "top", label: "Top" },
  { id: "bottom", label: "Bottom" },
] as const;
export type ViewId = (typeof VIEWS)[number]["id"];

export type Selection = {
  id: number;
  name: string;
  globalId: string;
  ifcType: string;
  psets: ReturnType<typeof extractPropertiesOnDemand>;
};

export type DrawingDef = { id: number; name: string; kind: string };

// ---------- Section (single cut + box) ----------
export type SectionAxis = "down" | "front" | "side";
export type SectionMode = "plane" | "box";
type Triple = [number, number, number];
export type SectionState = {
  on: boolean;
  mode: SectionMode;
  // single cut
  axis: SectionAxis;
  pos: number; // 0..100 (% of the model along the axis)
  flip: boolean;
  // box: fractions (0..1) of the model bounds on the renderer's x, y (up), z axes
  lo: Triple;
  hi: Triple;
};
export const SECTION_DEFAULT: SectionState = {
  on: false,
  mode: "plane",
  axis: "down",
  pos: 50,
  flip: false,
  lo: [0, 0, 0],
  hi: [1, 1, 1],
};
export const SECTION_AXES: { id: SectionAxis; label: string }[] = [
  { id: "down", label: "Floor plan" },
  { id: "front", label: "Front–back" },
  { id: "side", label: "Left–right" },
];
export const BOX_AXES = [
  { i: 0, label: "Left–Right" },
  { i: 1, label: "Bottom–Top" },
  { i: 2, label: "Back–Front" }, // if "Front" is actually the back of your model, swap these two names
] as const;

export type ElecStyle = "flat" | "perspective";
export type ElecRoom = { id: number; no: string; name: string; storey: string; points: number };

export type Api = {
  home(): void;
  view(v: ViewId): void;
  drawing(id: number): void;
  focus(): void;
  hide(): void;
  isolate(): void;
  showAll(): void;
  clear(): void;
  setLayer(k: LayerKey, show: boolean): void;
  boxAroundSelection(): void;
  zoomRate(rate: number): void; // >0 zoom in, <0 zoom out, 0 stop
  setMove(x: number, y: number): void; // x = strafe right, y = forward
  setVertical(v: number): void; // 1 up, -1 down, 0 stop
  modeChanged(m: Mode): void;
  fitAll: () => void;
  undo(): void;
  redo(): void;
  search(query: string): Promise<number>; // returns how many objects matched
  explain(action: "play" | "pause" | "next" | "replay" | "close"): void; // play also resumes
  identify(on: boolean): void;
  voice(on: boolean): void; // speaker for Explain and Identify
  electrical(o: ElecOptions): void; // labels on switches, sockets, lights
  elecRooms(): Promise<ElecRoom[]>; // rooms with electrical points, to choose from
  elecPdf(style: ElecStyle, o: { blankWalls: boolean; lengths: boolean }, rooms: Set<number>): Promise<void>; // those rooms as a PDF
  stats(): Promise<StatsData | null>; // spaces, zones, areas for the Space stats panel
  showIds(ids: number[], isolate: boolean): void; // highlight (or isolate) and frame
  zoneColors(m: Map<number, [number, number, number, number]> | null): void;
  isolate3d(ids: number[] | null): void; // only these spaces visible (null = release)
};

// ---------- Constants ----------
// Camera offset direction per view (Y-up: +Z front, +X right, +Y top).
export const VIEW_DIR: Record<ViewId, V3> = {
  iso: { x: 1, y: 0.8, z: 1 },
  front: { x: 0, y: 0, z: 1 },
  back: { x: 0, y: 0, z: -1 },
  right: { x: 1, y: 0, z: 0 },
  left: { x: -1, y: 0, z: 0 },
  top: { x: 0, y: 1, z: 0.02 },
  bottom: { x: 0, y: -1, z: 0.02 },
};

export const MODE_HELP: Record<Mode, string> = {
  orbit: "Drag to rotate · Pinch to zoom · Two fingers to move",
  pan: "Drag to move the view · Pinch to zoom",
  walk: "Stick to walk · Drag to look around · Tap a dot to open a drawer",
  fly: "Stick to fly · Drag to look · ▲▼ up and down",
};

// IFC types treated as "voids" and "spaces" (both spellings, in case the index keeps original case).
export const OPENING_TYPES = [
  "IFCOPENINGELEMENT",
  "IfcOpeningElement",
  "IFCOPENINGSTANDARDCASE",
  "IfcOpeningStandardCase",
];
export const SPACE_TYPES = ["IFCSPACE", "IfcSpace"];

export const BG: [number, number, number, number] = [1, 1, 1, 1]; // white

// ---------- Tuning ----------
export const PINCH_GAIN = 700;
export const ZOOM_K = 0.0014;
export const ZOOM_LEVER_MAX = 25;
export const ZOOM_BUTTON_RATE = 10;
export const WHEEL_GAIN = 0.2; // mouse wheel zoom: lower = slower per scroll
export const WHEEL_MAX = 30; // cap per wheel event, so a fast scroll can't jump
export const ORBIT_GAIN = 1; // drag rotation speed: 1 = unchanged, lower = slower (try 0.6)
export const BOOST_DELAY = 1.5; // seconds held at normal speed before it starts speeding up
export const BOOST_RAMP = 3; // seconds to go from normal to top speed
export const BOOST_MAX = 3; // top speed, as a multiple of the chosen speed
export const MOVE_MS = 350;
export const LOOK_SENS = 0.005;
export const MOVE_SPEED = 0.3; // model radii per second at normal speed
export const SPEEDS = [0.3, 1, 3] as const;
export const SPEED_LABELS = ["Slow", "Normal", "Fast"] as const;
export const DEFAULT_SPEED_IDX = 1; // start on "Normal"
export const DOUBLE_TAP_MS = 350;
export const DEBUG = true;

// ---------- Small helpers ----------
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const isV3 = (v: unknown): v is V3 => {
  const c = v as V3 | null;
  return !!c && typeof c.x === "number" && typeof c.y === "number" && typeof c.z === "number";
};
export const toV3 = (v: unknown): V3 | null => (isV3(v) ? { x: v.x, y: v.y, z: v.z } : null);
export const asBox = (b: unknown): Box | null => {
  const c = b as Box | null;
  return c && isV3(c.min) && isV3(c.max) ? c : null;
};
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a: V3, k: number): V3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
export const norm = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : { x: 0, y: 0, z: 0 };
};
export const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const centerOf = (b: Box): V3 => mul(add(b.min, b.max), 0.5);
export const lerp = (a: V3, b: V3, t: number): V3 => add(a, mul(sub(b, a), t));

// Express IDs of every entity whose type is in `types`, from the parser's type index.
export function idsOfTypes(store: unknown, types: string[]): number[] {
  const out: number[] = [];
  try {
    const byType = (store as { entityIndex?: { byType?: Map<string, Iterable<number>> } }).entityIndex?.byType;
    if (!byType) return out;
    for (const t of types) {
      const v = byType.get(t);
      if (v) for (const id of v) out.push(id);
    }
  } catch (e) {
    console.warn("type index lookup failed", e);
  }
  return out;
}

// Every IfcTypeProduct-style definition (IfcBeamType, IfcWallType, ...). They are templates,
// not building parts. Relationship classes like IFCRELDEFINESBYTYPE are skipped.
export function typeProductIds(store: unknown): number[] {
  const out: number[] = [];
  try {
    const byType = (store as { entityIndex?: { byType?: Map<string, Iterable<number>> } }).entityIndex?.byType;
    if (!byType) return out;
    for (const [name, ids] of byType) {
      const n = name.toUpperCase();
      if (n.endsWith("TYPE") && !n.startsWith("IFCREL")) for (const id of ids) out.push(id);
    }
  } catch (e) {
    console.warn("type product lookup failed", e);
  }
  return out;
}

// IFC class name of one entity (scans the type index, so call it only on tap).
export function typeNameOf(store: unknown, id: number): string {
  try {
    const byType = (store as { entityIndex?: { byType?: Map<string, Iterable<number>> } }).entityIndex?.byType;
    if (!byType) return "";
    for (const [name, ids] of byType) {
      const c = ids as unknown as { has?: (n: number) => boolean; includes?: (n: number) => boolean };
      if (typeof c.has === "function") {
        if (c.has(id)) return name;
      } else if (typeof c.includes === "function") {
        if (c.includes(id)) return name;
      } else {
        for (const i of ids) if (i === id) return name;
      }
    }
  } catch {
    /* ignore */
  }
  return "";
}

// Express IDs of elements whose "Status" property is DEMOLISH (EPset_Status or Pset_*Common).
// Reads the STEP text: Status property -> property set -> IfcRelDefinesByProperties -> objects.
export function readDemolishedIds(text: string): number[] {
  const props = new Set<number>();
  const propRe =
    /#(\d+)\s*=\s*IFCPROPERTY(?:ENUMERATEDVALUE|SINGLEVALUE)\s*\(\s*'Status'\s*,([\s\S]*?)\)\s*;/gi;
  let m: RegExpExecArray | null;
  while ((m = propRe.exec(text))) if (/DEMOLISH/i.test(m[2])) props.add(Number(m[1]));
  if (props.size === 0) return [];

  const psets = new Set<number>();
  const setRe = /#(\d+)\s*=\s*IFCPROPERTYSET\s*\(([\s\S]*?)\)\s*;/gi;
  while ((m = setRe.exec(text))) {
    const refs = splitArgs(m[2])[4]?.match(/#(\d+)/g) ?? [];
    if (refs.some((r) => props.has(Number(r.slice(1))))) psets.add(Number(m[1]));
  }
  if (psets.size === 0) return [];

  const out = new Set<number>();
  const relRe = /#(\d+)\s*=\s*IFCRELDEFINESBYPROPERTIES\s*\(([\s\S]*?)\)\s*;/gi;
  while ((m = relRe.exec(text))) {
    const a = splitArgs(m[2]);
    const ps = refId(a[5]);
    if (ps === null || !psets.has(ps)) continue;
    for (const r of a[4]?.match(/#(\d+)/g) ?? []) out.add(Number(r.slice(1)));
  }
  return [...out];
}
// ---------- Bonsai drawing cameras: read placement straight from the STEP text ----------
export const KIND: Record<string, string> = {
  PLAN_VIEW: "Plan",
  REFLECTED_PLAN_VIEW: "Ceiling plan",
  ELEVATION_VIEW: "Elevation",
  SECTION_VIEW: "Section",
  MODEL_VIEW: "3D view",
};
export const KIND_ORDER = ["Plan", "Ceiling plan", "Elevation", "Section", "3D view"];

// Bonsai cameras look down their local -Z, so the camera sits on the +Z side.
// If every drawing opens from the BACK of the model, change this to -1.
export const DRAWING_FLIP = 1;

type Axes = { x: V3; y: V3; z: V3 };
type StepEnt = { type: string; args: string };

export function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inStr = false;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      cur += c;
      if (c === "'") {
        if (s[i + 1] === "'") {
          cur += "'";
          i++;
        } else inStr = false;
      }
      continue;
    }
    if (c === "'") {
      inStr = true;
      cur += c;
      continue;
    }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const refId = (a?: string): number | null => {
  const m = a ? /^#(\d+)$/.exec(a.trim()) : null;
  return m ? Number(m[1]) : null;
};
const numList = (a?: string): number[] =>
  a ? a.replace(/[()]/g, "").split(",").map((n) => Number(n)) : [];

// IFC is Z-up; the renderer is Y-up: (x, y, z) -> (x, z, -y)
export const ifcToScene = (v: V3): V3 => ({ x: v.x, y: v.z, z: -v.y });

// Origin shift the geometry pipeline applied (IFC world -> renderer). Field name varies by version.
export function readShift(result: unknown): V3 {
  const r = result as Record<string, unknown>;
  const ci = (r.coordinateInfo ?? r.coordinate_info) as
    | { originShift?: unknown; origin_shift?: unknown }
    | undefined;
  const raw = ci?.originShift ?? ci?.origin_shift ?? r.coordinateShift ?? r.originShift;
  if (Array.isArray(raw) && raw.length >= 3) {
    return { x: Number(raw[0]), y: Number(raw[1]), z: Number(raw[2]) };
  }
  return isV3(raw) ? { x: raw.x, y: raw.y, z: raw.z } : { x: 0, y: 0, z: 0 };
}

// Placement of each drawing annotation in IFC world coordinates: origin and local +Z.
export type Frame = { pos: V3; z: V3 };

export function readDrawingFrames(text: string, ids: number[]): Map<number, Frame> {
  const ents = new Map<number, StepEnt>();
  const re =
    /#(\d+)\s*=\s*(IFCLOCALPLACEMENT|IFCAXIS2PLACEMENT3D|IFCDIRECTION|IFCCARTESIANPOINT|IFCANNOTATION)\s*\(([\s\S]*?)\)\s*;/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) ents.set(Number(m[1]), { type: m[2], args: m[3] });

  type Fr = Axes & { o: V3 };
  const ZERO: V3 = { x: 0, y: 0, z: 0 };
  const vecOf = (id: number | null, type: string): V3 | null => {
    const e = id ? ents.get(id) : undefined;
    if (!e || e.type !== type) return null;
    const n = numList(e.args);
    return { x: n[0] ?? 0, y: n[1] ?? 0, z: n[2] ?? 0 };
  };

  const localFrame = (a2: number | null): Fr => {
    let z: V3 = { x: 0, y: 0, z: 1 };
    let xr: V3 = { x: 1, y: 0, z: 0 };
    let o: V3 = ZERO;
    const e = a2 ? ents.get(a2) : undefined;
    if (e && e.type === "IFCAXIS2PLACEMENT3D") {
      const a = splitArgs(e.args);
      o = vecOf(refId(a[0]), "IFCCARTESIANPOINT") ?? ZERO;
      z = vecOf(refId(a[1]), "IFCDIRECTION") ?? z;
      xr = vecOf(refId(a[2]), "IFCDIRECTION") ?? xr;
    }
    z = norm(z);
    const d = dot(xr, z);
    let x = norm({ x: xr.x - d * z.x, y: xr.y - d * z.y, z: xr.z - d * z.z });
    if (len(x) < 1e-9) {
      x = norm(cross(Math.abs(z.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }, z));
    }
    return { x, y: cross(z, x), z, o };
  };

  const worldFrame = (pl: number | null, depth = 0): Fr => {
    const ident: Fr = { x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 }, o: ZERO };
    const e = pl ? ents.get(pl) : undefined;
    if (!e || e.type !== "IFCLOCALPLACEMENT" || depth > 50) return ident;
    const a = splitArgs(e.args);
    const local = localFrame(refId(a[1]));
    const parent = worldFrame(refId(a[0]), depth + 1);
    const rot = (v: V3): V3 => add(add(mul(parent.x, v.x), mul(parent.y, v.y)), mul(parent.z, v.z));
    return { x: rot(local.x), y: rot(local.y), z: rot(local.z), o: add(parent.o, rot(local.o)) };
  };

  const out = new Map<number, Frame>();
  for (const id of ids) {
    const e = ents.get(id);
    if (!e || e.type !== "IFCANNOTATION") continue;
    const w = worldFrame(refId(splitArgs(e.args)[5])); // ObjectPlacement
    out.set(id, { pos: w.o, z: norm(w.z) });
  }
  return out;
}