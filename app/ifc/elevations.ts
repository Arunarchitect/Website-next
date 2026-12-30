// Room elevations for electricians: every wall of every IfcSpace seen from inside, with the switch
// boards, sockets, lights and equipment on it, and the ceiling points in plan.
// Geometry only; elecPdf.ts puts it on paper. Lengths are metres, heights are above the finished floor.
import { commentOf, groupBoards, readRelations, text } from "./electrical";
import type { ElecData, Fixture } from "./electrical";
import { argsOf } from "./drawing";
import type { Model } from "./drawing";
import type { Box } from "./ifc-utils";
import type { LinearData, LinearKind } from "./linear";

// ---------- Tuning ----------
const JOG = 0.3; // steps in the wall smaller than this (columns) do not make a wall of their own
const STRAIGHT = 0.15; // metres; a long light no wider than this runs straight
const ON_WALL = 0.3; // how far from the room's edge a point may be and still be on that wall
const NEAR = 0.45; // furniture this close to a wall is in its picture
const DEEPEST = 2.7; // ...unless it reaches further into the room than a bed
const SIGHT = 4; // metres around the room that can be seen through its open sides
const OPEN_BELOW = 0.2; // with less of its length built than this, a side counts as open
const LOW_SILL = 0.7; // windows starting lower than this leave no wall to measure from
const PASSING = 0.3; // a strip or track light with less than this in a room is not one of its points
const GAP_MIN = 0.3; // shorter gaps between walls are not shown as openings

// ---------- Types ----------
export type P2 = [number, number];
export type Piece = { positions: ArrayLike<number>; indices?: ArrayLike<number>; origin?: ArrayLike<number>; color?: ArrayLike<number> };
export type Span = [number, number];
// s runs left to right as seen from inside the room, h up from the finished floor.
export type Rect = { s0: number; s1: number; h0: number; h1: number };
export type Point = {
  no: string;
  wall: number; // index in Room.walls, -1 = free standing
  kind: "board" | "light" | "fan" | "equipment";
  s: number; // centre along the wall
  h: number; // centre height
  bottom: number;
  from: number; // distance from the wall's datum
  edge: { s: number; d: number; opening: Opening } | null; // nearest door or window edge on this wall
  items: Fixture[];
  rects: Rect[]; // one for each module
  at: P2; // plan position
  warn: string;
};
export type CeilingPoint = {
  no: string;
  kind: "light" | "strip" | "fan" | "equipment";
  item: Fixture;
  poly: P2[]; // outline in plan
  at: P2;
  xs: number[]; // where to measure to along the plan's two axes: the middle, or both ends of a long light
  ys: number[];
  beside: { d: number; wall: string } | null; // LED strip: the wall it runs along, to its centre line
  length: number;
  run: { kind: LinearKind; total: number; here: number; sure: boolean; parts: [P2, P2][] } | null; // strip or track light: its parts in this room
  h: number; // underside
};
export type Opening = Rect & { id: number; kind: "door" | "window"; edges: number[] }; // edges: its sides that are on this wall
export type Wall = {
  name: string;
  a: P2; // left end, seen from inside
  b: P2;
  t: P2; // direction left to right
  n: P2; // outwards
  length: number;
  open: boolean;
  built: Span[];
  solid: Span[]; // built, without doors and low windows
  gaps: Span[]; // no wall, door or window
  openings: Opening[];
  scene: number[]; // elements in the picture of this wall
  datum: { s: number; label: string };
};
export type Room = {
  id: number;
  no: string;
  name: string;
  storey: string;
  ffl: number; // renderer Y of the finished floor
  floor: number; // the room's own floor above FFL (negative in sunken toilets)
  top: number; // ceiling above FFL
  outline: P2[]; // clockwise, plan metres
  walls: Wall[];
  points: Point[];
  ceiling: CeilingPoint[];
  overhead: number[]; // elements in the picture of the ceiling
  around: number[]; // everything to be seen from inside the room
  structure: Set<number>; // walls, slabs and the like among those: never drawn see-through
  lid: Set<number>; // ceiling and what is above it, lifted off for the view from above
  refX: { v: number; label: string } | null; // walls the ceiling points are set out from
  refY: { v: number; label: string } | null;
};
export type Quantity = { group: string; name: string; n: number };
export type ElecSheets = {
  rooms: Room[]; // with something electrical in them
  empty: string[]; // the others
  loose: { f: Fixture; where: string }[]; // points outside every room
  quantities: Quantity[];
  checks: { room: number; text: string }[]; // room: id of the room it is about
  linear: LinearData; // strip and track lights of the whole model
  lamps: { room: number; text: string }[]; // rooms whose ceiling lights are not at the ceiling
};
export type SheetSource = {
  model: Model;
  data: ElecData;
  boxOf: (id: number) => Box | null;
  piecesOf: (id: number) => Iterable<Piece> | undefined;
  skip: Set<number>; // demolished elements
};

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1];
const size = (a: P2) => Math.hypot(a[0], a[1]);
const unit = (a: P2): P2 => [a[0] / (size(a) || 1), a[1] / (size(a) || 1)];
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

// ---------- Outline of a space ----------
// Border of the bottom faces: works for extrusions, breps and tessellations alike.
export function footprint(pieces: Iterable<Piece>): { outline: P2[]; y0: number; y1: number } | null {
  const tris: number[][][] = [];
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of pieces) {
    const o = p.origin ?? [0, 0, 0];
    const at = (i: number) => [p.positions[i * 3] + o[0], p.positions[i * 3 + 1] + o[1], p.positions[i * 3 + 2] + o[2]];
    const n = p.indices?.length ?? p.positions.length / 3;
    for (let i = 0; i + 2 < n; i += 3) {
      const t = [0, 1, 2].map((k) => at(p.indices ? p.indices[i + k] : i + k));
      tris.push(t);
      for (const v of t) {
        y0 = Math.min(y0, v[1]);
        y1 = Math.max(y1, v[1]);
      }
    }
  }
  const key = (v: number[]) => `${Math.round(v[0] * 1000)},${Math.round(v[2] * 1000)}`;
  const pts = new Map<string, P2>();
  const edges = new Map<string, [string, string]>();
  for (const t of tris) {
    if (t.some((v) => v[1] - y0 > 0.005)) continue;
    const k = t.map(key);
    if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) continue;
    t.forEach((v, i) => pts.set(k[i], [v[0], -v[2]]));
    for (let i = 0; i < 3; i++) {
      const [a, b] = [k[i], k[(i + 1) % 3]];
      // An edge shared by two triangles is inside the face.
      if (!edges.delete(`${b}|${a}`) && !edges.delete(`${a}|${b}`)) edges.set(`${a}|${b}`, [a, b]);
    }
  }
  const next = new Map<string, string[]>();
  const link = (a: string, b: string) => next.set(a, [...(next.get(a) ?? []), b]);
  edges.forEach(([a, b]) => {
    link(a, b);
    link(b, a);
  });
  const area = (l: P2[]) => l.reduce((n, p, i) => n + p[0] * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * p[1], 0) / 2;
  let best: P2[] = [];
  const used = new Set<string>();
  for (const start of next.keys()) {
    if (used.has(start)) continue;
    const loop: P2[] = [];
    for (let at: string | undefined = start; at !== undefined && !used.has(at); ) {
      used.add(at);
      loop.push(pts.get(at)!);
      at = next.get(at)?.find((k) => !used.has(k));
    }
    if (loop.length > 2 && Math.abs(area(loop)) > Math.abs(area(best))) best = loop;
  }
  if (best.length < 3) return null;
  if (area(best) > 0) best.reverse(); // clockwise: left to right as seen from inside
  return { outline: tidy(best), y0, y1 };
}

// Drops points on a straight line and small steps such as columns in a corner.
function tidy(loop: P2[]): P2[] {
  let l = loop;
  for (let guard = 0; guard < 200; guard++) {
    const n = l.length;
    if (n <= 4 && l.every((p, i) => size(sub(l[(i + 1) % n], p)) > 0.02)) {
      const straight = l.findIndex((p, i) => {
        const u = unit(sub(p, l[(i + n - 1) % n]));
        const v = unit(sub(l[(i + 1) % n], p));
        return Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.01;
      });
      if (straight < 0 || n <= 3) return l;
      l = l.filter((_, i) => i !== straight);
      continue;
    }
    const line = l.findIndex((p, i) => {
      const before = sub(p, l[(i + n - 1) % n]);
      const after = sub(l[(i + 1) % n], p);
      if (size(before) < 0.02) return true;
      const [u, v] = [unit(before), unit(after)];
      return Math.abs(u[0] * v[1] - u[1] * v[0]) < 0.01 && dot(u, v) > 0;
    });
    if (line >= 0) {
      l = l.filter((_, i) => i !== line);
      continue;
    }
    // p0 -> p1, short p1 -> p2, p2 -> p3 going on in the same direction: one wall.
    const i = l.findIndex((p1, k) => {
      const p0 = l[(k + n - 1) % n];
      const p2 = l[(k + 1) % n];
      const p3 = l[(k + 2) % n];
      return size(sub(p2, p1)) < JOG && dot(unit(sub(p1, p0)), unit(sub(p3, p2))) > 0.98;
    });
    if (i < 0) return l;
    const [i0, i2, i3] = [(i + n - 1) % n, (i + 1) % n, (i + 2) % n];
    const first = sub(l[i], l[i0]);
    const second = sub(l[i3], l[i2]);
    const on = (p: P2, o: P2, d: P2): P2 => {
      const u = unit(d);
      const k = dot(sub(p, o), u);
      return [o[0] + u[0] * k, o[1] + u[1] * k];
    };
    const copy = [...l];
    if (size(first) >= size(second)) copy[i3] = on(l[i3], l[i0], first);
    else copy[i0] = on(l[i0], l[i2], second);
    l = copy.filter((_, k) => k !== i && k !== i2);
  }
  return l;
}

function hull(points: P2[]): P2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (l: P2[]) => {
    const out: P2[] = [];
    for (const q of l) {
      while (out.length > 1) {
        const [a, b] = [sub(out[out.length - 1], out[out.length - 2]), sub(q, out[out.length - 1])];
        if (a[0] * b[1] - a[1] * b[0] > 1e-9) break;
        out.pop();
      }
      out.push(q);
    }
    out.pop();
    return out;
  };
  return p.length < 3 ? p : [...half(p), ...half(p.reverse())];
}

export function insideOf(p: P2, l: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++)
    if (l[i][1] > p[1] !== l[j][1] > p[1] && p[0] < ((l[j][0] - l[i][0]) * (p[1] - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0])
      inside = !inside;
  return inside;
}
export function edgeDistance(p: P2, l: P2[]): number {
  return Math.min(
    ...l.map((a, i) => {
      const d = sub(l[(i + 1) % l.length], a);
      const k = Math.max(0, Math.min(1, dot(sub(p, a), d) / (dot(d, d) || 1)));
      return size(sub(p, [a[0] + d[0] * k, a[1] + d[1] * k]));
    }),
  );
}
const join = (spans: Span[], gap = 0.02): Span[] => {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
};

// Spans without the holes; slivers beside a door frame are dropped.
const cut = (spans: Span[], holes: Span[]): Span[] =>
  holes
    .reduce((l, [a, b]) => l.flatMap(([p, q]): Span[] => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]])), spans)
    .filter(([p, q]) => q - p > 0.03);

// ---------- Reading ----------
const WALLS = new Set(["IFCWALL", "IFCWALLSTANDARDCASE", "IFCWALLELEMENTEDCASE", "IFCCURTAINWALL", "IFCCOLUMN", "IFCCOLUMNSTANDARDCASE"]);
const DOORS = new Set(["IFCDOOR", "IFCDOORSTANDARDCASE"]);
const WINDOWS = new Set(["IFCWINDOW", "IFCWINDOWSTANDARDCASE"]);
// Not in the pictures: not physical, outside, or run inside walls. Curtains would hide the wall.
const UNSEEN = /^IFC(SPACE|OPENING|ANNOTATION|GRID|VIRTUAL|SITE|BUILDINGELEMENTPROXY|VEHICLE|GEOGRAPHIC|EARTHWORKS|FOOTING|PILE|PIPE|DUCT|CABLE|VALVE|DISTRIBUTIONCHAMBER|TANK|BOREHOLE|ELEMENTASSEMBLY)|(TYPE|STYLE)$/;
const STRUCTURE = /WALL|COLUMN|SLAB|ROOF|BEAM|DOOR|WINDOW/;
const EQUIPMENT = new Set(["IFCELECTRICAPPLIANCE", "IFCUNITARYEQUIPMENT", "IFCBOILER", "IFCPUMP"]);

export function readSheets({ model: m, data, boxOf, piecesOf, skip }: SheetSource): ElecSheets {
  const { parent, typeOf, psets } = readRelations(m);
  const typeName = (id: number) => {
    const t = typeOf.get(id);
    return t === undefined ? "" : text(argsOf(m, t)[2]);
  };
  const nameOf = (id: number) => (typeName(id) || text(argsOf(m, id)[2])).replace(/_/g, " ").trim();

  // World vertices as plan point + height, read once per element.
  const cache = new Map<number, [number, number, number][]>();
  const verts = (id: number) => {
    let v = cache.get(id);
    if (!v) {
      v = [];
      const seen = new Set<string>();
      for (const p of piecesOf(id) ?? []) {
        const o = p.origin ?? [0, 0, 0];
        for (let i = 0; i + 2 < p.positions.length; i += 3) {
          const q: [number, number, number] = [p.positions[i] + o[0], -(p.positions[i + 2] + o[2]), p.positions[i + 1] + o[1]];
          const k = q.map((n) => Math.round(n * 500)).join();
          if (!seen.has(k)) {
            seen.add(k);
            v.push(q);
          }
        }
      }
      cache.set(id, v);
    }
    return v;
  };
  const plan = (id: number): P2[] => hull(verts(id).map((v): P2 => [v[0], v[1]]));

  const byClass = (set: Set<string>) => {
    const out: { id: number; box: Box }[] = [];
    m.ents.forEach((e, id) => {
      if (!set.has(e.type) || skip.has(id)) return;
      const box = boxOf(id);
      if (box) out.push({ id, box });
    });
    return out;
  };
  const walls = byClass(WALLS);
  const doors = byClass(DOORS);
  const windows = byClass(WINDOWS);
  const seen: { id: number; box: Box; type: string }[] = [];
  m.ents.forEach((e, id) => {
    if (e.type.startsWith("IFCREL") || UNSEEN.test(e.type) || skip.has(id)) return;
    const box = boxOf(id);
    if (box && !/curtain(?!\s*wall)/i.test(`${text(argsOf(m, id)[2])} ${typeName(id)}`)) seen.push({ id, box, type: e.type });
  });

  // Equipment that is not labelled in 3D: AC units, TV, cooker hood, water heater...
  const known = new Set(data.fixtures.map((f) => f.id));
  const equipment: Fixture[] = byClass(EQUIPMENT)
    .filter(({ id }) => !known.has(id))
    .map(({ id, box }) => ({
      id,
      kind: "fans",
      tag: text(argsOf(m, id)[7]) || nameOf(id) || `#${id}`,
      comment: commentOf(m, psets, id),
      at: { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 },
      box,
      bottom: box.min.y,
      floor: 0,
    }));
  const isEquipment = new Set(equipment.map((f) => f.id));

  // ---- Rooms ----
  type Draft = Room & { y0: number; y1: number; level: number; fixtures: Fixture[] };
  const drafts: Draft[] = [];
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCSPACE" || skip.has(id)) return;
    const shape = footprint(piecesOf(id) ?? []);
    if (!shape) return;
    let p = parent.get(id);
    for (let n = 0; p !== undefined && n < 20 && m.ents.get(p)?.type !== "IFCBUILDINGSTOREY"; n++) p = parent.get(p);
    const storey = data.floors.find((f) => f.id === p) ?? data.floors.filter((f) => f.y <= shape.y0 + 0.4).pop();
    // The storey's finished floor, unless the room is on a level of its own.
    const ffl = storey && Math.abs(storey.y - shape.y0) <= 0.2 ? storey.y : shape.y0;
    const a = argsOf(m, id);
    drafts.push({
      id,
      no: "",
      name: text(a[7]) || text(a[2]) || `Space #${id}`,
      storey: storey?.name ?? "",
      level: storey?.y ?? shape.y0,
      ffl,
      floor: shape.y0 - ffl,
      top: shape.y1 - ffl,
      outline: shape.outline,
      walls: [],
      points: [],
      ceiling: [],
      overhead: [],
      around: [],
      structure: new Set(),
      lid: new Set(),
      refX: null,
      refY: null,
      y0: shape.y0,
      y1: shape.y1,
      fixtures: [],
    });
  });
  drafts.sort((a, b) => a.level - b.level || natural(a.name, b.name));

  // ---- Which room is it in? The IFC says so, else the position does. ----
  const loose: ElecSheets["loose"] = [];
  const roomOf = (f: Fixture): Draft | undefined => {
    let p = parent.get(f.id);
    for (let n = 0; p !== undefined && n < 20; n++) {
      const own = drafts.find((r) => r.id === p);
      if (own) return own;
      p = parent.get(p);
    }
    const at: P2 = [f.at.x, -f.at.z];
    const level = drafts.filter((r) => f.at.y >= r.y0 - 0.3 && f.at.y <= r.y1 + 0.6);
    return (
      level.find((r) => insideOf(at, r.outline)) ??
      level
        .map((r) => ({ r, d: edgeDistance(at, r.outline) }))
        .filter((x) => x.d <= ON_WALL)
        .sort((x, y) => x.d - y.d)[0]?.r
    );
  };
  const storeyName = (id: number) => {
    let p = parent.get(id);
    for (let n = 0; p !== undefined && n < 20; n++) {
      if (/^IFC(BUILDINGSTOREY|SITE|BUILDING)$/.test(m.ents.get(p)?.type ?? "")) return text(argsOf(m, p)[2]);
      p = parent.get(p);
    }
    return "";
  };
  const linear = new Map(data.linear.lights.map((l) => [l.id, l]));
  for (const f of [...data.fixtures, ...equipment]) {
    // A strip or track light is a point of every room it runs through.
    const parts = linear.get(f.id)?.parts ?? [];
    const through = drafts.filter((d) => parts.reduce((sum, p) => sum + (p.space === d.id ? p.length : 0), 0) >= PASSING);
    through.forEach((d) => d.fixtures.push(f));
    if (through.length) continue;
    const r = roomOf(f);
    if (r) r.fixtures.push(f);
    else loose.push({ f, where: storeyName(f.id) });
  }

  const checks: ElecSheets["checks"] = [];
  const lamps: ElecSheets["lamps"] = [];
  const used = drafts.filter((r) => r.fixtures.length);
  used.forEach((r, i) => {
    r.no = String(i + 1).padStart(2, "0");
    readRoom(r);
  });

  // ---- One room ----
  function readRoom(r: Draft) {
    const n = r.outline.length;
    const lo: P2 = [Math.min(...r.outline.map((p) => p[0])) - 0.5, Math.min(...r.outline.map((p) => p[1])) - 0.5];
    const hi: P2 = [Math.max(...r.outline.map((p) => p[0])) + 0.5, Math.max(...r.outline.map((p) => p[1])) + 0.5];
    const close = ({ box: b }: { box: Box }) =>
      b.max.x > lo[0] && b.min.x < hi[0] && -b.min.z > lo[1] && -b.max.z < hi[1] && b.max.y > r.y0 + 0.05 && b.min.y < r.y1 - 0.05;
    const near = { walls: walls.filter(close), doors: doors.filter(close), windows: windows.filter(close), seen: seen.filter(close) };

    // Start with the wall at the top of the plan, then clockwise.
    let first = 0;
    let bestUp = -Infinity;
    for (let i = 0; i < n; i++) {
      const [a, b] = [r.outline[i], r.outline[(i + 1) % n]];
      const t = unit(sub(b, a));
      const up = t[0] > 0.7 ? (a[1] + b[1]) / 2 : -Infinity;
      if (up > bestUp) [bestUp, first] = [up, i];
    }
    for (let k = 0; k < n; k++) {
      const a = r.outline[(first + k) % n];
      const b = r.outline[(first + k + 1) % n];
      const t = unit(sub(b, a));
      const wn: P2 = [-t[1], t[0]];
      const length = size(sub(b, a));
      // Extent of an element in the wall's own axes: s along, d outwards, h up.
      const frame = (id: number) => {
        const out = { s0: Infinity, s1: -Infinity, d0: Infinity, d1: -Infinity, h0: Infinity, h1: -Infinity };
        for (const [x, y, z] of verts(id)) {
          const q = sub([x, y], a);
          const [s, d, h] = [dot(q, t), dot(q, wn), z - r.ffl];
          out.s0 = Math.min(out.s0, s);
          out.s1 = Math.max(out.s1, s);
          out.d0 = Math.min(out.d0, d);
          out.d1 = Math.max(out.d1, d);
          out.h0 = Math.min(out.h0, h);
          out.h1 = Math.max(out.h1, h);
        }
        return out;
      };
      const clip = (s0: number, s1: number): Span | null => {
        const c: Span = [Math.max(0, s0), Math.min(length, s1)];
        return c[1] - c[0] > 0.02 ? c : null;
      };

      const openings: Opening[] = [];
      for (const [kind, list] of [["door", near.doors], ["window", near.windows]] as const)
        for (const { id } of list) {
          const q = frame(id);
          if (q.d1 < -0.05 || q.d0 > 0.4 || q.s1 - q.s0 < q.d1 - q.d0) continue;
          const c = clip(q.s0, q.s1);
          if (!c || c[1] - c[0] < 0.1) continue;
          const edges = [q.s0, q.s1].filter((s) => s > -0.02 && s < length + 0.02); // a door that runs on past the corner has none there
          openings.push({ id, kind, s0: c[0], s1: c[1], h0: Math.max(q.h0, r.floor), h1: Math.min(q.h1, r.top), edges });
        }
      const built: Span[] = [];
      for (const { id } of near.walls) {
        const q = frame(id);
        const c = clip(q.s0, q.s1);
        // Its face is at the edge of the room, and it stands higher than a parapet.
        if (c && q.d0 < 0.1 && q.d1 > 0.02 && q.h1 > 1.5) built.push(c);
      }
      const solid = join([...built, ...openings.map((o): Span => [o.s0, o.s1])], 0.05);
      const gaps: Span[] = [];
      let at = 0;
      for (const [s0, s1] of [...solid, [length, length] as Span]) {
        if (s0 - at > GAP_MIN) gaps.push([at, s0]);
        at = Math.max(at, s1);
      }
      const covered = solid.reduce((sum, [p, q]) => sum + q - p, 0);

      const scene = near.seen
        .filter(({ id, type }) => {
          const q = frame(id);
          if (q.s1 < 0.01 || q.s0 > length - 0.01 || q.h0 > r.top || q.h1 < r.floor || q.d0 > 0.4) return false;
          if (/WALL|COLUMN/.test(type)) return q.d0 > -0.15;
          if (/BEAM|MEMBER|PLATE|ROOF/.test(type)) return q.d0 > -0.35;
          if (/DOOR|WINDOW/.test(type)) return q.d0 > -0.3;
          // Tiles and panels on the wall, and worktops; not the floor or the ceiling.
          if (/SLAB|COVERING/.test(type)) return (q.d0 > -0.12 && q.h1 - q.h0 > 0.05) || (q.h0 > 0.2 && q.h1 < 1.6 && q.d0 > -1 && q.d1 > -NEAR);
          return q.d1 > -NEAR && q.d0 > -DEEPEST;
        })
        .map(({ id }) => id);

      r.walls.push({
        name: String.fromCharCode(65 + (k % 26)),
        a,
        b,
        t,
        n: wn,
        length,
        open: covered < length * OPEN_BELOW,
        built: join(built, 0.05),
        solid: cut(join(built, 0.05), openings.filter((o) => o.h0 < LOW_SILL).map((o): Span => [o.s0, o.s1])),
        gaps,
        openings: openings.sort((p, q) => p.s0 - q.s0),
        scene,
        datum: { s: 0, label: "" },
      });
    }

    // Distances must start at something you can touch: a corner where a solid wall comes in, the end
    // of the wall itself, or a door or window edge. Glazed sides stand back from the room's outline,
    // so a corner next to them is no place to hold a tape.
    const REACH = 0.05;
    r.walls.forEach((w, i) => {
      const before = r.walls[(i + n - 1) % n];
      const after = r.walls[(i + 1) % n];
      const turn = (p: Wall, q: Wall) => p.t[0] * q.t[1] - p.t[1] * q.t[0]; // < 0: an ordinary inside corner
      const starts = (q: Wall) => q.solid.some(([s0]) => s0 < REACH);
      const stops = (q: Wall) => q.solid.some(([, s1]) => s1 > q.length - REACH);
      const gapAt = (at: number) => w.gaps.some(([p, q]) => p < at + REACH && q > at - REACH); // not across an opening
      const left = gapAt(0) ? false : turn(before, w) < 0 ? stops(before) : starts(w) && stops(before);
      const right = gapAt(w.length) ? false : turn(w, after) < 0 ? starts(after) : stops(w) && starts(after);
      const edges = w.openings.flatMap((o) => [
        { s: o.s0, label: `left edge of ${o.kind}` },
        { s: o.s1, label: `right edge of ${o.kind}` },
      ]);
      const ends = w.solid.flatMap(([p, q]) => [
        { s: p, label: "left end of wall" },
        { s: q, label: "right end of wall" },
      ]);
      const real = [...edges, ...ends].filter((e) => e.s > REACH && e.s < w.length - REACH).sort((p, q) => p.s - q.s);
      const name = (side: string, inside: boolean) => `${side} ${inside ? "corner" : "outside corner"}`;
      w.datum = left
        ? { s: 0, label: name("left", turn(before, w) < 0) }
        : right
          ? { s: w.length, label: name("right", turn(w, after) < 0) }
          : (real[0] ?? { s: 0, label: "edge of the room; no solid corner here" });
    });

    // ---- Points on walls, points at the ceiling ----
    const modules = r.fixtures.filter((f) => !isEquipment.has(f.id) && (f.kind === "switches" || f.kind === "sockets"));
    const rest = r.fixtures.filter((f) => !modules.includes(f));
    const groups = [
      ...groupBoards(modules).map((b) => ({ items: b.items, kind: "board" as const })),
      ...rest.map((f) => ({
        items: [f],
        kind: isEquipment.has(f.id) ? ("equipment" as const) : f.kind === "lights" ? ("light" as const) : ("fan" as const),
      })),
    ];
    const points: Point[] = [];
    const ceiling: CeilingPoint[] = [];
    for (const { items, kind } of groups) {
      const c: P2 = [items.reduce((v, f) => v + f.at.x, 0) / items.length, items.reduce((v, f) => v - f.at.z, 0) / items.length];
      const height = items.reduce((v, f) => v + f.at.y, 0) / items.length - r.ffl;
      const high = Math.max(...items.map((f) => f.box.max.y)) - r.ffl;
      const low = Math.min(...items.map((f) => f.box.min.y)) - r.ffl;
      let best: { w: number; s: number; score: number } | null = null;
      r.walls.forEach((w, i) => {
        const q = sub(c, w.a);
        const s = dot(q, w.t);
        if (s < -0.12 || s > w.length + 0.12) return;
        let along = 0;
        let deep = 0;
        let back = Infinity;
        for (const f of items) {
          const v = verts(f.id).map(([x, y]) => sub([x, y], w.a));
          const ss = v.map((p) => dot(p, w.t));
          const dd = v.map((p) => dot(p, w.n));
          along = Math.max(along, Math.max(...ss) - Math.min(...ss));
          deep = Math.max(deep, Math.max(...dd) - Math.min(...dd));
          back = Math.min(back, Math.abs(Math.max(...dd)), Math.abs(Math.min(...dd)));
        }
        const flat = deep <= along + 0.003; // lies against this wall, not end on
        if (kind !== "equipment" && !flat) return;
        if (back > ON_WALL) return;
        const score = back + (flat ? 0 : 0.2) + (w.open ? 0.5 : 0);
        if (!best || score < best.score) best = { w: i, s, score };
      });
      const hit = best as { w: number; s: number; score: number } | null;
      const span = Math.max(...items.map((f) => Math.max(f.box.max.x - f.box.min.x, f.box.max.z - f.box.min.z)));
      const upright = high - low;
      const thick = Math.min(...items.map((f) => Math.min(f.box.max.x - f.box.min.x, f.box.max.z - f.box.min.z)));
      const above = high > r.top - 0.12;
      const light = kind === "light" ? linear.get(items[0].id) : undefined;
      const strip = kind === "light" && (span > 1 || !!light) && upright < span;
      const hangs =
        strip ||
        (kind === "light" && high > 1.6 && (!hit || (above && upright < 0.05) || (upright < thick && span < thick * 1.5))) || // a flat disc
        (kind === "fan" && (!hit || above || upright < thick)) || // an exhaust lying flat is in the ceiling
        (kind === "equipment" && low > 1.6 && (!hit || (above && low > 2.2)));
      if (hangs) {
        const f = items[0];
        const parts = strip && light ? light.parts.filter((p) => p.space === r.id) : [];
        const main = [...parts].sort((p, q) => q.length - p.length)[0];
        const run = light && main && {
          kind: light.kind,
          total: light.length,
          here: parts.reduce((sum, p) => sum + p.length, 0),
          sure: light.sure,
          parts: light.straight ? parts.map((p): [P2, P2] => [[p.a.x, -p.a.z], [p.b.x, -p.b.z]]) : [],
        };
        ceiling.push({
          no: "",
          kind: strip ? "strip" : (kind as "light" | "fan" | "equipment"),
          item: f,
          poly: plan(f.id),
          at: run?.parts.length ? [(main.a.x + main.b.x) / 2, -(main.a.z + main.b.z) / 2] : c,
          xs: [],
          ys: [],
          beside: null,
          length: light?.length ?? span,
          run: run ?? null,
          h: low,
        });
        continue;
      }
      const w = hit ? r.walls[hit.w] : null;
      const rects = items.map((f): Rect => {
        const v = verts(f.id);
        const ss = v.map(([x, y]) => (w ? dot(sub([x, y], w.a), w.t) : x));
        return { s0: Math.min(...ss), s1: Math.max(...ss), h0: f.box.min.y - r.ffl, h1: f.box.max.y - r.ffl };
      });
      // Middle of the plate, not the average of its modules.
      const s = (Math.min(...rects.map((q) => q.s0)) + Math.max(...rects.map((q) => q.s1))) / 2;
      const order = items.map((_, i) => i).sort((p, q) => rects[p].s0 - rects[q].s0);
      const edge =
        w?.openings
          .flatMap((opening) => opening.edges.map((e) => ({ s: e, d: Math.abs(e - s), opening })))
          .filter((e) => !w.gaps.some(([p, q]) => p < Math.max(e.s, s) - 0.02 && q > Math.min(e.s, s) + 0.02)) // not across an open part
          .sort((p, q) => p.d - q.d)[0] ?? null;
      const inOpening = w?.openings.find((o) => s > o.s0 + 0.02 && s < o.s1 - 0.02 && height > o.h0 + 0.02 && height < o.h1 - 0.02);
      points.push({
        no: "",
        wall: hit ? hit.w : -1,
        kind,
        s,
        h: height,
        bottom: low,
        from: w ? Math.abs(s - w.datum.s) : 0,
        edge,
        // Left to right, each module with its own outline.
        items: order.map((i) => items[i]),
        rects: order.map((i) => rects[i]),
        at: c,
        warn:
          kind !== "board" || !w
            ? ""
            : inOpening
              ? `is inside a ${inOpening.kind} opening`
              : dot(sub(c, w.a), w.n) > 0.12
                ? "is on the outer face of the wall, not in the room; its distance is still from the corner inside"
                : "",
      });
    }
    const last = (p: Point) => (p.wall < 0 ? 99 : p.wall);
    points.sort((p, q) => last(p) - last(q) || p.s - q.s || q.h - p.h);
    let count = 0;
    let gear = 0;
    for (const p of points) p.no = p.kind === "equipment" ? `E${++gear}` : String(++count);
    r.points = points;

    // Ceiling points are set out from two walls at right angles that really exist.
    const longest = [...r.walls].sort((p, q) => q.length - p.length)[0];
    const x: P2 = Math.abs(longest.t[0]) >= Math.abs(longest.t[1]) ? longest.t : longest.n;
    const ex: P2 = x[0] < 0 ? [-x[0], -x[1]] : x;
    const ey: P2 = [-ex[1], ex[0]];
    const glazed: string[] = [];
    const reference = (e: P2, names: [string, string]) => {
      const sides = r.walls
        .filter((w) => Math.abs(dot(w.n, e)) > 0.98 && !w.open)
        .map((w) => ({
          v: dot(w.a, e),
          low: dot(w.n, e) < 0,
          length: w.length,
          name: w.name,
          solid: w.solid.reduce((sum, [p, q]) => sum + q - p, 0) >= w.length * 0.4, // not a glazed side
        }))
        .sort((p, q) => Number(q.solid) - Number(p.solid) || q.length - p.length);
      const s = sides.find((q) => q.solid && q.low && q.length > 0.5) ?? sides[0];
      if (s && !s.solid && r.fixtures.some((f) => f.kind === "lights" || f.kind === "fans")) glazed.push(s.name);
      return s ? { v: s.v, label: `Wall ${s.name} (${s.low ? names[0] : names[1]})` } : null;
    };
    r.refX = reference(ex, ["left", "right"]);
    r.refY = reference(ey, ["bottom", "top"]);
    ceiling.sort((p, q) => Number(p.kind === "strip") - Number(q.kind === "strip") || dot(q.at, ey) - dot(p.at, ey) || dot(p.at, ex) - dot(q.at, ex));
    ceiling.forEach((c, i) => {
      c.no = `C${i + 1}`;
      const [x, y] = [ex, ey].map((e): Span => {
        const v = c.poly.map((p) => dot(p, e));
        return [Math.min(...v), Math.max(...v)];
      });
      const flexible = c.kind === "strip" && c.run?.kind === "strip"; // other long lights are fittings, such as track lights
      const [lx, ly] = [x[1] - x[0], y[1] - y[0]];
      if (!flexible) {
        // A fitting: its middle. A long straight one, such as a track light: its centre line and both ends.
        const long = c.kind === "strip" && Math.min(lx, ly) < STRAIGHT;
        c.xs = long && lx > ly ? x : [dot(c.at, ex)];
        c.ys = long && ly > lx ? y : [dot(c.at, ey)];
      } else if (Math.min(lx, ly) < STRAIGHT) {
        for (const w of r.walls) {
          if (w.open || Math.abs(dot(w.t, lx > ly ? ex : ey)) < 0.98) continue;
          const s = c.poly.map((p) => dot(sub(p, w.a), w.t));
          if (Math.min(w.length, Math.max(...s)) - Math.max(0, Math.min(...s)) < 0.5) continue; // not beside it
          const d = Math.abs(dot(sub(c.at, w.a), w.n));
          if (!c.beside || d < c.beside.d) c.beside = { d, wall: w.name };
        }
      }
    });
    r.ceiling = ceiling;

    const overhead = (b: Box, type: string) => {
      const [h0, h1] = [b.min.y - r.ffl, b.max.y - r.ffl];
      if (/COVERING/.test(type)) return h1 - h0 < 0.35 && h0 > r.top - 0.5 && h0 < r.top + 0.6;
      if (/SLAB|ROOF/.test(type)) return h0 > r.top - 0.05;
      if (/BEAM/.test(type)) return h1 > r.top;
      return h0 > 1.5 && /LIGHT|LAMP|FAN|APPLIANCE|UNITARY|AIRTERMINAL|SENSOR|ALARM|MEMBER/.test(type);
    };
    // The slab above starts higher than the room does, so it is looked for in the whole model.
    r.overhead = seen.filter(({ box: b, type }) => b.max.x > lo[0] && b.min.x < hi[0] && -b.min.z > lo[1] && -b.max.z < hi[1] && b.min.y < r.y1 + 1 && overhead(b, type)).map(({ id }) => id);

    const inSight = seen.filter(({ box: b }) => b.max.x > lo[0] - SIGHT && b.min.x < hi[0] + SIGHT && -b.min.z > lo[1] - SIGHT && -b.max.z < hi[1] + SIGHT && b.max.y > r.y0 - 0.4 && b.min.y < r.y1 + 0.8);
    r.around = inSight.map(({ id }) => id);
    r.structure = new Set(inSight.filter(({ type }) => STRUCTURE.test(type)).map(({ id }) => id));
    r.lid = new Set(inSight.filter(({ box: b, type }) => (/COVERING|SLAB|ROOF|BEAM|MEMBER/.test(type) ? b.min.y - r.ffl > Math.min(1.9, r.top - 0.6) : b.min.y - r.ffl > r.top - 0.1 && !/LIGHT|LAMP|FAN|APPLIANCE/.test(type))).map(({ id }) => id));

    const where = `${r.no} ${r.name}`;
    const mm = (v: number) => Math.round(v * 1000);
    if (glazed.length && ceiling.some((c) => c.xs.length))
      checks.push({ room: r.id, text: `${where}: ceiling points are set out from the wall line of side ${glazed.join(" and ")}, which is mostly glass; the glass may stand back from it.` });
    const free = points.filter((p) => p.wall >= 0 && p.kind !== "equipment" && /no solid/.test(r.walls[p.wall].datum.label));
    if (free.length) checks.push({ room: r.id, text: `${where}: no solid corner to measure point ${free.map((p) => p.no).join(", ")} from.` });
    const fans = ceiling.filter((c) => c.kind === "fan" && c.h < 2.1);
    if (fans.length) checks.push({ room: r.id, text: `${where}: ${fans.map((c) => c.no).join(", ")} hang${fans.length > 1 ? "" : "s"} only ${mm(Math.min(...fans.map((c) => c.h)))} mm above the floor in the model.` });
    const off = ceiling.filter((c) => c.kind === "light" && Math.abs(c.h - r.top) > 0.15);
    if (off.length) lamps.push({ room: r.id, text: `${where} (${mm(Math.abs(off[0].h - r.top))} ${off[0].h > r.top ? "above" : "below"})` });
    const strips = ceiling.filter((c) => c.kind === "strip" && c.h < 0.05);
    if (strips.length) checks.push({ room: r.id, text: `${where}: LED strip ${strips.map((c) => c.no).join(", ")} is modelled at floor level.` });
    for (const p of points) {
      if (p.warn) checks.push({ room: r.id, text: `${where}: point ${p.no} ${p.warn}.` });
      if (p.kind === "board" && p.wall < 0) checks.push({ room: r.id, text: `${where}: point ${p.no} is not on a wall; confirm its position on site.` });
      const silent = p.items.filter((f) => p.kind === "board" && !f.comment);
      if (silent.length) checks.push({ room: r.id, text: `${where}: point ${p.no} has ${silent.length} module${silent.length > 1 ? "s" : ""} without a comment (${[...new Set(silent.map((f) => f.tag))].join(", ")}).` });
    }
  }

  // ---- Quantities ----
  const total = new Map<string, Quantity>();
  const GROUP = { switches: "Switches and regulators", sockets: "Sockets", lights: "Lights", fans: "Fans and exhausts" };
  for (const f of [...data.fixtures, ...equipment]) {
    const group = isEquipment.has(f.id) ? "Equipment" : GROUP[f.kind];
    const name = nameOf(f.id) || f.tag;
    const q = total.get(`${group}|${name}`);
    if (q) q.n++;
    else total.set(`${group}|${name}`, { group, name, n: 1 });
  }
  const order = [...Object.values(GROUP), "Equipment"];
  return {
    rooms: used,
    empty: drafts.filter((r) => !r.fixtures.length).map((r) => r.name),
    loose,
    quantities: [...total.values()].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || natural(a.name, b.name)),
    checks,
    lamps,
    linear: data.linear,
  };
}

// Plan axes with the room's longest wall lying flat, so rooms at an angle are drawn straight.
export function planAxes(r: Room): { ex: P2; ey: P2 } {
  const w = [...r.walls].sort((p, q) => q.length - p.length)[0];
  const x: P2 = Math.abs(w.t[0]) >= Math.abs(w.t[1]) ? w.t : w.n;
  const ex: P2 = x[0] < 0 ? [-x[0], -x[1]] : x;
  return { ex, ey: [-ex[1], ex[0]] };
}
export { dot, unit };
