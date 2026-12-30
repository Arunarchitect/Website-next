// Electrical labels: tag, comment and height above the finished floor for switches, sockets,
// lights and appliances. Builds its own DOM, like explain.ts. Call update() every frame.
import type { Renderer } from "@ifc-lite/renderer";
import { argsOf, list, ref, worldPlacement } from "./drawing";
import type { Model } from "./drawing";
import { clamp } from "./ifc-utils";
import type { Box, V3 } from "./ifc-utils";
import { LINEAR, metres } from "./linear";
import type { LinearData, LinearLight, LinearPart } from "./linear";
import { cardArea, controlRects, inside, isShooting, keepClear, overlap, searchPlace, SPOTS, spotRect } from "./placing";
import type { Rect } from "./placing";
import { ceilingDistances, sideDistances } from "./sides";
import type { Cast, Side } from "./sides";

// ---------- Tuning ----------
const MAX_CARDS = 40;
const BOARD_GAP = 0.09; // metres between modules that share one card (a switch board)
const BOARD_LEVEL = 0.02; // ...and how much their heights may differ
const FINISH_REACH = 0.15; // metres; a floor finish this close to the storey level belongs to it
const SEE_GAP = 0.08; // metres; fixtures may sit this deep in the wall finish
const RAY_BUDGET_MS = 4; // visibility checks per frame
const GAP = 4; // px between cards
const SIDES_NEAR = 6; // metres; side distances are shown for boards this close
const CEILING_FROM = 1.7; // metres above the floor; lights and fans higher than this hang from the ceiling
const CEILING_SIZE = 1.3; // metres; longer ones are strips, which keep their height
const SIDES_PX = 34; // px a side distance needs on screen for its number
const RUN_PX = 60; // px a strip or track light needs on screen for its length
const CONTROLS =
  ".ifc-modes, .ifc-joy, .ifc-vert, .ifc-jump, .ifc-through, .ifc-zoom, .ifc-mbar, .ifc-exbar, .ifc-selbar, .ifc-status, .ifc-menus, .ifc-pop, .ifc-secbar, .ifc-sheet, .ifc-photo";
const NS = "http://www.w3.org/2000/svg";

// ---------- Types ----------
export type ElecKind = "switches" | "sockets" | "lights" | "fans";
export const ELEC_KINDS: { id: ElecKind; label: string }[] = [
  { id: "switches", label: "Switches, regulators, DB" },
  { id: "sockets", label: "Sockets" },
  { id: "lights", label: "Lights" },
  { id: "fans", label: "Fans, exhausts, sensors" },
];
export type ElecOptions = {
  on: boolean;
  kinds: Record<ElecKind, boolean>;
  comments: boolean;
  sides: boolean; // distances along the wall
  lengths: boolean; // of strip and track lights, on the labels and in the PDFs
  from: "centre" | "bottom"; // which part of the fixture the height is measured to
};
export const ELEC_DEFAULT: ElecOptions = {
  on: false,
  kinds: { switches: true, sockets: true, lights: true, fans: true },
  comments: true,
  sides: true,
  lengths: true,
  from: "centre",
};
export type Fixture = {
  id: number;
  kind: ElecKind;
  tag: string; // Tag, else type name, else name
  comment: string;
  at: V3; // centre, renderer metres
  box: Box;
  bottom: number; // lowest point, renderer Y
  floor: number; // finished floor, renderer Y
};
export type FloorLevel = {
  id: number;
  name: string;
  storey: number; // level written in the IFC storey, metres
  finish: number; // level the heights are measured from, metres
  y: number; // the same in the renderer
};
export type ElecData = {
  fixtures: Fixture[];
  floors: FloorLevel[]; // low to high
  counts: Record<ElecKind, number>;
  linear: LinearData; // strip and track lights, with their lengths in each space
};

const KIND_OF: Record<string, ElecKind> = {
  IFCSWITCHINGDEVICE: "switches",
  IFCELECTRICDISTRIBUTIONBOARD: "switches",
  IFCDISTRIBUTIONBOARD: "switches",
  IFCPROTECTIVEDEVICE: "switches",
  IFCOUTLET: "sockets",
  IFCJUNCTIONBOX: "sockets",
  IFCLIGHTFIXTURE: "lights",
  IFCLAMP: "lights",
  IFCFAN: "fans",
  IFCSENSOR: "fans",
  IFCALARM: "fans",
};
// Fans are often modelled as appliances. Other appliances are left out: their socket is labelled.
const FAN = /fan(?![a-z])|exhaust/i;

// Quick check from the parser's index, before the IFC text is read.
export function hasElectrical(store: unknown): boolean {
  const byType = (store as { entityIndex?: { byType?: Map<string, Iterable<number>> } }).entityIndex?.byType;
  if (!byType) return false;
  for (const [name, ids] of byType) if (KIND_OF[name.toUpperCase()]) for (const _ of ids) return true;
  return false;
}

// ---------- Reading ----------
// STEP string -> text: 'It''s' and \X2\00B0\X0\ escapes.
export function text(raw?: string): string {
  const m = /'((?:[^']|'')*)'/.exec(raw ?? "");
  if (!m) return "";
  return m[1]
    .replace(/''/g, "'")
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, h: string) =>
      (h.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join(""),
    )
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .trim();
}

// Who contains what, element types and property sets. Shared with the electrician's sheets.
export function readRelations(m: Model) {
  const parent = new Map<number, number>();
  const typeOf = new Map<number, number>();
  const psets = new Map<number, number[]>();
  const refs = (s?: string) => (s?.startsWith("(") ? list(s).map(ref) : [ref(s)]);
  m.ents.forEach((e, id) => {
    if (!e.type.startsWith("IFCREL")) return;
    const a = argsOf(m, id);
    if (e.type === "IFCRELCONTAINEDINSPATIALSTRUCTURE") refs(a[4]).forEach((c) => parent.set(c, ref(a[5])));
    else if (e.type === "IFCRELAGGREGATES") refs(a[5]).forEach((c) => parent.set(c, ref(a[4])));
    else if (e.type === "IFCRELDEFINESBYTYPE") refs(a[4]).forEach((o) => typeOf.set(o, ref(a[5])));
    else if (e.type === "IFCRELDEFINESBYPROPERTIES")
      refs(a[4]).forEach((o) => psets.set(o, [...(psets.get(o) ?? []), ref(a[5])]));
  });
  return { parent, typeOf, psets };
}

// The Comments property of any electrical property set on the element.
export function commentOf(m: Model, psets: Map<number, number[]>, id: number): string {
  for (const ps of psets.get(id) ?? []) {
    if (m.ents.get(ps)?.type !== "IFCPROPERTYSET") continue;
    const a = argsOf(m, ps);
    if (!/elec/i.test(a[2] ?? "") || !a[4]?.startsWith("(")) continue;
    for (const r of list(a[4])) {
      const b = argsOf(m, ref(r));
      if (/^comments?$/i.test(text(b[0]))) return text(b[2]);
    }
  }
  return "";
}

// The level most of the floor finish is at, if that differs from the level the storey states.
export function finishLevel(storey: number, tops: { top: number; area: number }[]): number {
  const near = tops.filter((t) => Math.abs(t.top - storey) <= FINISH_REACH);
  const total = near.reduce((n, t) => n + t.area, 0);
  const sumAt = (y: number) => near.reduce((n, t) => n + (Math.abs(t.top - y) <= 0.006 ? t.area : 0), 0);
  if (!total || sumAt(storey) >= total * 0.1) return storey;
  return near.reduce((a, b) => (sumAt(b.top) > sumAt(a.top) ? b : a)).top;
}

export function readElectrical(
  m: Model,
  boxOf: (id: number) => Box | null,
  shiftZ: number, // IFC height of the renderer's Y = 0, metres
  skip: Set<number>, // demolished elements
): Omit<ElecData, "linear"> {
  const { parent, typeOf, psets } = readRelations(m);

  // Finished floors: tops of the floor coverings.
  const tops: { top: number; area: number }[] = [];
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCCOVERING" || skip.has(id)) return;
    const own = argsOf(m, id)[8] ?? "";
    const t = typeOf.get(id);
    const use = /^\.(?!NOTDEFINED)/.test(own) ? own : t === undefined ? "" : (argsOf(m, t)[9] ?? "");
    const b = use === ".FLOORING." ? boxOf(id) : null;
    if (b) tops.push({ top: b.max.y + shiftZ, area: (b.max.x - b.min.x) * (b.max.z - b.min.z) });
  });

  // Storey level: from its placement. Bonsai files often leave that at 0 and only fill in Elevation.
  const floors: FloorLevel[] = [];
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCBUILDINGSTOREY") return;
    const a = argsOf(m, id);
    const place = ref(a[5]);
    const world = m.ents.has(place) ? worldPlacement(m, place).o[2] : 0;
    const above = m.ents.has(place) ? ref(argsOf(m, place)[0]) : -1;
    const base = m.ents.has(above) ? worldPlacement(m, above).o[2] : 0;
    const elevation = Number(a[9]) || 0;
    const storey = (Math.abs(world - base) > 1e-6 ? world : base + elevation) * m.unit;
    const finish = finishLevel(storey, tops);
    floors.push({ id, name: text(a[2]) || `Storey #${id}`, storey, finish, y: finish - shiftZ });
  });
  floors.sort((a, b) => a.y - b.y);

  // The storey it belongs to, unless it is clearly on another one. Else the nearest floor below.
  const floorOf = (id: number, y: number): FloorLevel | undefined => {
    let p = parent.get(id);
    for (let n = 0; p !== undefined && n < 20 && m.ents.get(p)?.type !== "IFCBUILDINGSTOREY"; n++) p = parent.get(p);
    const own = floors.find((f) => f.id === p);
    if (own && y >= own.y - 0.05) {
      const next = floors.find((f) => f.y > own.y + 2.2); // skips helper levels such as "Lintel"
      if (!next || y < next.y + 0.3) return own;
    }
    return floors.filter((f) => f.y <= y + 0.05).pop() ?? floors[0];
  };

  const comment = (id: number) => commentOf(m, psets, id);

  const fixtures: Fixture[] = [];
  const counts: Record<ElecKind, number> = { switches: 0, sockets: 0, lights: 0, fans: 0 };
  m.ents.forEach((e, id) => {
    const t = typeOf.get(id);
    // IFC2X3 has only IfcFlowTerminal and the like; there the type says what it is.
    const cls = [e.type, (m.ents.get(t ?? -1)?.type ?? "").replace(/TYPE$/, "")];
    const fan = () => FAN.test(text(argsOf(m, id)[2])) || (t !== undefined && FAN.test(text(argsOf(m, t)[2])));
    const kind = KIND_OF[cls[0]] ?? KIND_OF[cls[1]] ?? (cls.includes("IFCELECTRICAPPLIANCE") && fan() ? "fans" : undefined);
    if (!kind || skip.has(id)) return;
    const b = boxOf(id);
    if (!b) return;
    const a = argsOf(m, id);
    const at = { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 };
    const floor = floorOf(id, at.y);
    counts[kind]++;
    fixtures.push({
      id,
      kind,
      tag: text(a[7]) || (t !== undefined ? text(argsOf(m, t)[2]) : "") || text(a[2]) || `#${id}`,
      comment: comment(id) || text(a[3]),
      at,
      box: b,
      bottom: b.min.y,
      floor: floor?.y ?? 0,
    });
  });
  return { fixtures, floors, counts };
}

// ---------- Boards ----------
export type Board = { ids: Set<number>; at: V3; bottom: number; floor: number; items: Fixture[] };

// Modules side by side at one height become one board with one card.
export function groupBoards(fixtures: Fixture[]): Board[] {
  const left = new Set(fixtures);
  const boards: Board[] = [];
  for (const first of fixtures) {
    if (!left.delete(first)) continue;
    const items = [first];
    for (let i = 0; i < items.length; i++)
      for (const f of left)
        if (
          f.floor === first.floor &&
          Math.abs(f.at.y - first.at.y) <= BOARD_LEVEL &&
          Math.hypot(f.at.x - items[i].at.x, f.at.z - items[i].at.z) <= BOARD_GAP
        ) {
          left.delete(f);
          items.push(f);
        }
    const mean = (k: "x" | "y" | "z") => items.reduce((n, f) => n + f.at[k], 0) / items.length;
    boards.push({
      ids: new Set(items.map((f) => f.id)),
      at: { x: mean("x"), y: mean("y"), z: mean("z") },
      bottom: Math.min(...items.map((f) => f.bottom)),
      floor: first.floor,
      items,
    });
  }
  return boards;
}

export const heightText = (b: Pick<Board, "at" | "bottom" | "floor">, from: ElecOptions["from"]): string => {
  const mm = Math.round(((from === "centre" ? b.at.y : b.bottom) - b.floor) * 1000);
  return `FFL ${mm < 0 ? "−" : "+"}${Math.abs(mm)}`;
};

// ---------- Labels ----------
type Label = {
  board: Board;
  box: Box;
  card: HTMLElement;
  head: HTMLElement; // height, or distances from the walls
  ceiling: boolean;
  line: SVGPathElement;
  light: LinearLight | null; // a strip or track light
  at: V3; // where the card points: the middle, or the part of a long light that is in sight
  runs: { part: LinearPart; halo: SVGPathElement; path: SVGPathElement; text: SVGTextElement; seen: boolean }[];
  dims: SVGTextElement[]; // numbers of the side distances
  seen: boolean;
  w: number;
  h: number;
  spot: number;
  sides: Side[] | null; // null = not measured
  sidesKey: string; // what they were measured for
};
type Deps = {
  view: () => { hiddenIds: Set<number>; isolatedIds: Set<number> | null; version: string; model: number }; // model changes with hide, isolate, layers
  cast: Cast; // ray that ignores electrical fixtures
  walls: Cast; // ray that meets walls and columns only
  clipped: (p: V3) => boolean; // cut away by the section
  load: () => Promise<ElecData | null>;
  onData: (d: ElecData) => void;
  say: (msg: string) => void;
};

export function createElectrical(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  deps: Deps,
  signal: AbortSignal,
) {
  const camera = renderer.getCamera();
  const layer = document.createElement("div");
  layer.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:3;display:none";
  const svg = document.createElementNS(NS, "svg");
  svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  layer.dataset.photo = ""; // part of saved pictures
  layer.appendChild(svg);
  host.appendChild(layer);
  signal.addEventListener("abort", () => layer.remove());

  let opts: ElecOptions = ELEC_DEFAULT;
  let data: ElecData | null = null;
  let loading = false;
  let labels: Label[] = [];
  let viewKey = "";
  let queue: Label[] = []; // still to be checked for this view
  let again = false; // the view changed during the round
  let dirty = false;
  let settled = true; // every label is up to date with the view

  function build() {
    labels.forEach((l) => {
      l.card.remove();
      l.line.remove();
      l.dims.forEach((t) => t.remove());
      l.runs.forEach((r) => [r.halo, r.path, r.text].forEach((el) => el.remove()));
    });
    labels = [];
    viewKey = "";
    queue = [];
    if (!data || !opts.on) return;
    layer.style.display = ""; // cards can only be measured while shown
    const linear = new Map(data.linear.lights.map((l) => [l.id, l]));
    for (const board of groupBoards(data.fixtures.filter((f) => opts.kinds[f.kind]))) {
      const card = document.createElement("div");
      card.className = "ifc-elec";
      card.style.cssText = "position:absolute;left:0;top:0;visibility:hidden";
      const add = (cls: string, value: string, to: HTMLElement) => {
        const el = document.createElement("div");
        el.className = cls;
        el.textContent = value; // never innerHTML: the text comes from the IFC file
        to.appendChild(el);
      };
      add("ifc-elec-h", heightText(board, opts.from), card);
      const head = card.firstElementChild as HTMLElement;
      const rows = new Map<string, { f: Fixture; n: number }>();
      for (const f of board.items) {
        const key = `${f.tag}|${opts.comments ? f.comment : ""}`;
        const row = rows.get(key);
        if (row) row.n++;
        else rows.set(key, { f, n: 1 });
      }
      for (const { f, n } of rows.values()) {
        const row = document.createElement("div");
        row.className = "ifc-elec-row";
        add("ifc-elec-tag", n > 1 ? `${f.tag} ×${n}` : f.tag, row);
        if (opts.comments && f.comment) add("ifc-elec-note", f.comment, row);
        card.appendChild(row);
      }
      const lights = board.items.flatMap((f) => linear.get(f.id) ?? []);
      if (opts.lengths)
        for (const l of lights) add("ifc-elec-len", `Length ${l.sure ? "" : "~"}${metres(l.length)}`, card);
      const runs = !opts.lengths
        ? []
        : lights.flatMap((l) =>
            l.parts.map((part) => {
              const look = LINEAR[l.kind];
              const path = (cls: string) => {
                const el = document.createElementNS(NS, "path");
                el.setAttribute("class", cls);
                el.style.display = "none";
                svg.appendChild(el);
                return el;
              };
              const halo = path("ifc-elec-halo");
              const run = path("ifc-elec-run");
              run.style.stroke = `rgb(${look.rgb})`;
              run.style.strokeWidth = String(look.width * 5);
              run.style.strokeDasharray = look.dash.map((d) => d * 4).join(" ");
              const text = document.createElementNS(NS, "text");
              text.setAttribute("class", "ifc-elec-dim");
              text.style.fill = `rgb(${look.rgb})`;
              text.style.display = "none";
              text.textContent = `${l.sure ? "" : "~"}${metres(part.length)}`;
              svg.appendChild(text);
              return { part, halo, path: run, text, seen: false };
            }),
          );
      const line = document.createElementNS(NS, "path");
      line.setAttribute("class", "ifc-elec-line");
      line.style.display = "none";
      svg.appendChild(line);
      const dims = [0, 1].map(() => {
        const t = document.createElementNS(NS, "text");
        t.setAttribute("class", "ifc-elec-dim");
        t.style.display = "none";
        svg.appendChild(t);
        return t;
      });
      layer.appendChild(card);
      const of = (f: "min" | "max", k: "x" | "y" | "z") => Math[f](...board.items.map((i) => i.box[f][k]));
      const corner = (f: "min" | "max") => ({ x: of(f, "x"), y: of(f, "y"), z: of(f, "z") });
      labels.push({
        board,
        box: { min: corner("min"), max: corner("max") },
        card,
        head,
        ceiling: false,
        line,
        light: lights[0] ?? null,
        at: board.at,
        runs,
        dims,
        seen: false,
        w: 0,
        h: 0,
        spot: 0,
        sides: null,
        sidesKey: "",
      });
    }
    measured = "";
  }

  // Card sizes, only when the screen changes, so placing them never makes the browser lay out again.
  let measured = "";
  function measure(w: number, h: number) {
    if (measured === `${w}x${h}`) return;
    measured = `${w}x${h}`;
    for (const l of labels) {
      l.w = l.card.offsetWidth;
      l.h = l.card.offsetHeight;
    }
  }

  function set(next: ElecOptions) {
    opts = next;
    layer.style.display = opts.on ? "" : "none";
    if (!opts.on || data) return build();
    if (loading) return;
    loading = true;
    deps
      .load()
      .then((d) => {
        if (signal.aborted || !d) return;
        data = d;
        deps.onData(d);
        build();
      })
      .catch((e) => {
        console.error("electrical", e);
        deps.say("Could not read the electrical fixtures");
      })
      .finally(() => (loading = false));
  }

  // Seen when nothing stands in front of it. The wall finish it is set in does not count.
  // A long light is looked for in every space it runs through; the parts in sight get their length.
  function visible(l: Label, w: number, h: number): boolean {
    if (!l.light) return sees(l, l.board.at, w, h);
    let first: V3 | null = null;
    const find = ({ a, b }: LinearPart) => {
      for (const k of [0.5, 0.25, 0.75, 0.08, 0.92]) {
        const p = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
        if (sees(l, p, w, h)) return p;
      }
      return null;
    };
    for (const r of l.runs) {
      const p = find(r.part);
      if (!!p !== r.seen) dirty = true;
      r.seen = !!p;
      first ??= p;
    }
    if (!l.runs.length) for (const part of l.light.parts) first ??= find(part);
    if (first && (first.x !== l.at.x || first.y !== l.at.y || first.z !== l.at.z)) {
      l.at = first;
      dirty = true;
    }
    return !!first;
  }
  function sees(l: Label, p: V3, w: number, h: number): boolean {
    const s = camera.projectToScreen(p, w, h);
    // A board cut by the edge of a photo still gets its card.
    const m = isShooting(host) ? 25 : 0;
    if (!s || s.x < -m || s.y < -m || s.x > w + m || s.y > h + m || deps.clipped(p)) return false;
    const { hiddenIds, isolatedIds } = deps.view();
    if ([...l.board.ids].every((id) => hiddenIds.has(id) || (isolatedIds && !isolatedIds.has(id)))) return false;
    const hit = renderer.raycastScene(s.x, s.y, { hiddenIds, isolatedIds })?.intersection;
    // The middle of a pendant or track light can be empty air, so a miss counts as seen.
    if (!hit || l.board.ids.has(hit.expressId)) return true;
    if (Math.hypot(hit.point.x - p.x, hit.point.y - p.y, hit.point.z - p.z) <= SEE_GAP) return true;
    // Is the surface behind it? Measured along the view, which also holds for parallel projection.
    const eye = camera.getPosition();
    const to = camera.getTarget();
    const flat = camera.getProjectionMode() === "orthographic";
    const v = flat ? { x: to.x - eye.x, y: to.y - eye.y, z: to.z - eye.z } : { x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z };
    return (hit.point.x - p.x) * v.x + (hit.point.y - p.y) * v.y + (hit.point.z - p.z) * v.z > 0;
  }

  // One board per call: distances along the wall for the nearest board that needs them.
  function measureSides(): boolean {
    if (!opts.sides) return false;
    const eye = camera.getPosition();
    const { model } = deps.view();
    for (const l of labels) {
      if (!l.seen || l.sidesKey === `${model}` || distance(l) > SIDES_NEAR) continue;
      const missed = `${model}|${viewKey}`; // no wall found from here: try again from another place
      if (l.sidesKey === missed) continue;
      l.sides = sideDistances(deps.cast, l.board.at, l.board.items.map((f) => f.box), eye);
      // Not on a wall: a light or fan at the ceiling is set out from the walls; its height says little.
      const { at, floor, items } = l.board;
      const size = Math.max(l.box.max.x - l.box.min.x, l.box.max.z - l.box.min.z);
      const hangs = /lights|fans/.test(items[0].kind) && at.y - floor > CEILING_FROM && size <= CEILING_SIZE;
      const xy = !l.sides && hangs ? ceilingDistances(deps.walls, at, floor) : [];
      l.ceiling = xy.length > 0;
      if (l.ceiling) l.sides = xy;
      const head = l.ceiling ? `From walls ${xy.map((s) => s.mm).join(" × ")}` : heightText(l.board, opts.from);
      if (l.head.textContent !== head) {
        l.head.textContent = head;
        measured = "";
      }
      l.sidesKey = l.sides ? `${model}` : missed;
      return true;
    }
    return false;
  }
  const minor = (l: Label) => (/lights|fans/.test(l.board.items[0].kind) ? 1 : 0);
  const distance = (l: Label) => {
    const eye = camera.getPosition();
    return Math.hypot(l.at.x - eye.x, l.at.y - eye.y, l.at.z - eye.z);
  };

  // Lines with end ticks and a number. Returns the path; fills `taken` so cards leave them readable.
  function drawSides(l: Label, on: boolean, w: number, h: number, taken: Rect[]): string {
    let d = "";
    l.dims.forEach((text, i) => {
      text.style.display = "none";
      const side = on ? l.sides?.[i] : undefined;
      if (!side) return;
      const at = (k: number) =>
        camera.projectToScreen(
          {
            x: side.a.x + (side.b.x - side.a.x) * k,
            y: side.a.y + (side.b.y - side.a.y) * k,
            z: side.a.z + (side.b.z - side.a.z) * k,
          },
          w,
          h,
        );
      // Only the part on the screen, so the number is never outside it.
      const seen = Array.from({ length: 21 }, (_, k) => at(k / 20)).filter(
        (p): p is NonNullable<typeof p> => !!p && p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h,
      );
      if (seen.length < 2) return;
      const a = seen[0];
      const b = seen[seen.length - 1];
      d += `M${a.x} ${a.y}L${b.x} ${b.y}`;
      for (const p of [at(0), at(1)]) if (p) d += `M${p.x} ${p.y - 6}v12`;
      if (Math.hypot(b.x - a.x, b.y - a.y) < SIDES_PX) return;
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2 - 6;
      text.textContent = String(side.mm);
      text.setAttribute("x", String(x));
      text.setAttribute("y", String(y));
      text.style.display = "";
      taken.push({ x: x - 16, y: y - 13, w: 32, h: 22 });
    });
    return d;
  }

  // A strip or track light: its line in the colour of the legend, with the length of each part in sight.
  function drawRuns(l: Label, on: boolean, w: number, h: number, taken: Rect[]) {
    for (const { part: { a, b }, halo, path, text, seen } of l.runs) {
      [halo, path, text].forEach((el) => (el.style.display = "none"));
      if (!on || !seen) continue;
      const pts = Array.from({ length: 41 }, (_, i) => {
        const k = i / 40;
        return camera.projectToScreen({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k }, w, h);
      }).filter((p): p is NonNullable<typeof p> => !!p && p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h);
      if (pts.length < 2) continue;
      const [p, q] = [pts[0], pts[pts.length - 1]];
      for (const el of [halo, path]) {
        el.setAttribute("d", `M${p.x} ${p.y}L${q.x} ${q.y}`);
        el.style.display = "";
      }
      if (Math.hypot(q.x - p.x, q.y - p.y) < RUN_PX) continue;
      // Along the line, where no other number is.
      for (const k of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const x = p.x + (q.x - p.x) * k;
        const y = p.y + (q.y - p.y) * k - 7;
        const r = { x: x - 24, y: y - 13, w: 48, h: 18 };
        if (taken.some((t) => overlap(r, t))) continue;
        text.setAttribute("x", String(x));
        text.setAttribute("y", String(y));
        text.style.display = "";
        taken.push(r);
        break;
      }
    }
  }

  function place(w: number, h: number) {
    measure(w, h);
    const taken = controlRects(host, canvas, CONTROLS);
    const area = cardArea(host, { x: 4, y: 4, w: w - 8, h: h - 8 }, w, h);
    const shooting = isShooting(host);
    const free = (r: Rect) =>
      inside(r, area) &&
      !taken.some((q) => overlap(r, q, GAP));

    // Boards and side distances first, for all of them: no card may cover any.
    const order = labels
      .map((l) => ({ l, far: distance(l), s: l.seen ? camera.projectToScreen(l.at, w, h) : null }))
      // In a photo, switch boards and sockets come before lights and fans.
      .sort((a, b) => (shooting ? minor(a.l) - minor(b.l) : 0) || a.far - b.far)
      .map(({ l, far, s }) => {
        // The box around a long light would keep half the screen clear.
        const keep = s && keepClear(camera, l.light ? null : l.box, s, w, h);
        if (keep) taken.push(keep);
        drawRuns(l, !!s, w, h, taken);
        return { l, s, keep, sides: drawSides(l, !!s && opts.sides && far <= SIDES_NEAR, w, h, taken) };
      });
    let shown = 0;
    // Nearest first, so what you stand in front of always gets its card.
    for (const { l, s, keep, sides } of order) {
      let rect: Rect | null = null;
      if (s && keep && shown < MAX_CARDS) {
        const at = (k: number) => spotRect(k, keep, l.w, l.h);
        const spot = [l.spot, ...SPOTS.keys()].find((k) => free(at(k)));
        if (spot !== undefined) {
          l.spot = spot;
          rect = at(spot);
        } else if (!shown || shooting) {
          const r = searchPlace(area, s, keep, l.w, l.h, free);
          if (free(r)) rect = r;
        }
      }
      l.card.style.visibility = rect ? "visible" : "hidden";
      l.line.style.display = s ? "" : "none";
      if (!s) continue;
      // Without room for a card only the dot stays; zoom in or step closer to read it.
      let d = `M${s.x - 2} ${s.y}h4${sides}`;
      if (rect) {
        shown++;
        taken.push(rect);
        l.card.style.transform = `translate(${Math.round(rect.x)}px,${Math.round(rect.y)}px)`;
        d += `M${s.x} ${s.y}L${clamp(s.x, rect.x, rect.x + rect.w)} ${clamp(s.y, rect.y, rect.y + rect.h)}`;
        // Dimension line down to the finished floor.
        const f = l.ceiling ? null : camera.projectToScreen({ ...l.at, y: l.board.floor }, w, h);
        if (f) d += `M${s.x} ${s.y}L${f.x} ${f.y}M${f.x - 6} ${f.y}h12`;
      }
      l.line.setAttribute("d", d);
    }
  }

  return {
    set,
    // All labels placed for the current view? The Photo tool waits for this.
    get ready() {
      return !opts.on || !data || layer.style.display === "none" || settled;
    },
    // Call every frame, after the render. `enabled` is false while a drawing is open.
    update(enabled: boolean) {
      if (!opts.on || !data) return;
      layer.style.display = enabled ? "" : "none";
      if (!enabled) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const p = camera.getPosition();
      const t = camera.getTarget();
      const key = [w, h, p.x, p.y, p.z, t.x, t.y, t.z, camera.getFOV(), camera.getOrthoSize?.(), camera.getProjectionMode(), deps.view().version].join();
      if (key !== viewKey) {
        viewKey = key;
        dirty = true;
        // Finish the running round first, so labels keep up while you walk.
        if (!queue.length) queue = [...labels];
        again = true;
      }
      const t0 = performance.now();
      while (queue.length && performance.now() - t0 < RAY_BUDGET_MS) {
        const l = queue.pop()!;
        const seen = visible(l, w, h);
        if (seen !== l.seen) dirty = true;
        l.seen = seen;
      }
      if (!queue.length && again) {
        again = false;
        queue = [...labels]; // one more round for the final view
      }
      const measuring = measureSides();
      if (measuring) dirty = true;
      settled = !queue.length && !again && !measuring;
      if (dirty) {
        dirty = false;
        place(w, h);
      }
    },
  };
}
