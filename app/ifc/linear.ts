// Strip lights, track lights and other long lights: what each one is, how long it is, and how much
// of it runs through each space. The 3D labels, the panel and the electrician's PDF share this.
// Lengths come from the geometry, because most models have no length property. All in metres.
import { argsOf, list, ref } from "./drawing";
import type { Model } from "./drawing";
import { readRelations, text } from "./electrical";
import type { FloorLevel, Fixture } from "./electrical";
import { edgeDistance, footprint, insideOf } from "./elevations";
import type { P2, Piece } from "./elevations";
import type { V3 } from "./ifc-utils";

// ---------- Tuning ----------
const TRACK = /track/i;
const STRIP = /strip|\bSL\b|\bcove\b|\brope\b|\bneon\b/i;
const LONG = 1; // metres; a thin light longer than this counts, whatever it is called
const SHORTEST = 0.1; // ...and one called strip or track from here on
const THIN = 0.15; // metres; thicker than this across means it is bent, or not a line at all
const BESIDE = 0.3; // a light this far outside a space still belongs to it (coves, wall thickness)
const SLIVER = 0.05; // metres; shorter bits of a light in a space go to its neighbour

// ---------- Types ----------
export type LinearKind = "strip" | "track" | "other";
// One look for each kind, the same on screen and on paper. dash: mm on paper, times 4 on screen.
export const LINEAR: Record<LinearKind, { label: string; rgb: [number, number, number]; dash: number[]; width: number }> = {
  strip: { label: "LED strip", rgb: [205, 0, 125], dash: [1.6, 0.9], width: 0.6 },
  track: { label: "Track light", rgb: [0, 140, 190], dash: [], width: 0.9 },
  other: { label: "Other linear light", rgb: [130, 85, 40], dash: [3, 0.8, 0.6, 0.8], width: 0.6 },
};
export const LINEAR_KINDS = Object.keys(LINEAR) as LinearKind[];
export const OUTSIDE = -1; // "space" of the parts that are in none

export type LinearPart = { space: number; length: number; a: V3; b: V3 }; // ends in renderer metres
export type LinearLight = {
  id: number;
  kind: LinearKind;
  name: string; // type name, else its own name
  length: number;
  straight: boolean; // false: bent; its length is from the IFC, or only its longest side
  sure: boolean; // false: only an estimate
  a: V3;
  b: V3;
  parts: LinearPart[]; // together exactly its length
};
export type LinearSpace = { id: number; name: string; storey: string };
export type LinearData = { lights: LinearLight[]; spaces: LinearSpace[] }; // spaces low to high, by name

export const metres = (v: number) => `${v.toFixed(2)} m`;

// ---------- Totals ----------
export type LinearSum = Record<LinearKind, { n: number; length: number }>;
const nothing = (): LinearSum => ({ strip: { n: 0, length: 0 }, track: { n: 0, length: 0 }, other: { n: 0, length: 0 } });

export function linearTotal(d: LinearData): LinearSum {
  const sum = nothing();
  for (const l of d.lights) {
    sum[l.kind].n++;
    sum[l.kind].length += l.length;
  }
  return sum;
}
export function linearIn(d: LinearData, space: number): LinearSum {
  const sum = nothing();
  for (const l of d.lights) {
    const length = l.parts.reduce((n, p) => n + (p.space === space ? p.length : 0), 0);
    if (!length) continue;
    sum[l.kind].n++;
    sum[l.kind].length += length;
  }
  return sum;
}
// A row for every space with linear lights in it, and one for what is outside them all.
export function linearRows(d: LinearData): { space: LinearSpace; sum: LinearSum }[] {
  return [...d.spaces, { id: OUTSIDE, name: "Outside the spaces", storey: "" }]
    .map((space) => ({ space, sum: linearIn(d, space.id) }))
    .filter(({ sum }) => LINEAR_KINDS.some((k) => sum[k].n));
}
// Different products of one kind, longest first.
export function linearTypes(d: LinearData, kind: LinearKind): { name: string; n: number; length: number }[] {
  const types = new Map<string, { name: string; n: number; length: number }>();
  for (const l of d.lights) {
    if (l.kind !== kind) continue;
    const t = types.get(l.name) ?? { name: l.name, n: 0, length: 0 };
    t.n++;
    t.length += l.length;
    types.set(l.name, t);
  }
  return [...types.values()].sort((a, b) => b.length - a.length);
}

// ---------- Measuring ----------
type N3 = [number, number, number];
const dot3 = (a: N3, b: N3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const v3 = (a: N3): V3 => ({ x: a[0], y: a[1], z: a[2] });

function measure(pieces: Iterable<Piece>): { length: number; across: number; a: N3; b: N3 } | null {
  const pts: N3[] = [];
  for (const p of pieces) {
    const o = p.origin ?? [0, 0, 0];
    for (let i = 0; i + 2 < p.positions.length; i += 3) pts.push([p.positions[i] + o[0], p.positions[i + 1] + o[1], p.positions[i + 2] + o[2]]);
  }
  if (!pts.length) return null;
  const box = (dir: N3) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      const s = dot3(p, dir);
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    return [lo, hi] as const;
  };
  const mid: N3 = [0, 1, 2].map((k) => {
    const e: N3 = [0, 0, 0];
    e[k] = 1;
    const [lo, hi] = box(e);
    return (lo + hi) / 2;
  }) as N3;
  // Main direction: towards the farthest point, refined with the spread of all points.
  const c = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  let far = 0;
  let dir: N3 = [1, 0, 0];
  for (const p of pts) {
    const d: N3 = [p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]];
    c[0] += d[0] * d[0];
    c[1] += d[0] * d[1];
    c[2] += d[0] * d[2];
    c[3] += d[1] * d[1];
    c[4] += d[1] * d[2];
    c[5] += d[2] * d[2];
    const l = Math.hypot(...d);
    if (l > far) [far, dir] = [l, [d[0] / l, d[1] / l, d[2] / l]];
  }
  if (!far) return null;
  for (let i = 0; i < 12; i++) {
    const n: N3 = [
      c[0] * dir[0] + c[1] * dir[1] + c[2] * dir[2],
      c[1] * dir[0] + c[3] * dir[1] + c[4] * dir[2],
      c[2] * dir[0] + c[4] * dir[1] + c[5] * dir[2],
    ];
    const l = Math.hypot(...n) || 1;
    dir = [n[0] / l, n[1] / l, n[2] / l];
  }
  // Lamp heads and clips tilt the result a little; nearly along an axis means along it.
  const k = [0, 1, 2].find((i) => Math.abs(dir[i]) > 0.9994);
  if (k !== undefined) dir = [0, 1, 2].map((i) => (i === k ? 1 : 0)) as N3;
  const [lo, hi] = box(dir);
  let across = 0;
  for (const p of pts) {
    const d: N3 = [p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]];
    const s = dot3(d, dir);
    across = Math.max(across, 2 * Math.hypot(d[0] - dir[0] * s, d[1] - dir[1] * s, d[2] - dir[2] * s));
  }
  const m = dot3(mid, dir);
  const end = (s: number): N3 => [mid[0] + dir[0] * (s - m), mid[1] + dir[1] * (s - m), mid[2] + dir[2] * (s - m)];
  return { length: hi - lo, across, a: end(lo), b: end(hi) };
}

// A property or quantity called Length, for bent lights.
function lengthOf(m: Model, psets: Map<number, number[]>, id: number): number {
  for (const ps of psets.get(id) ?? []) {
    const type = m.ents.get(ps)?.type;
    const a = argsOf(m, ps);
    const items = type === "IFCELEMENTQUANTITY" ? a[5] : type === "IFCPROPERTYSET" ? a[4] : undefined;
    if (!items?.startsWith("(")) continue;
    for (const r of list(items)) {
      const b = argsOf(m, ref(r));
      if (!/^length$/i.test(text(b[0]))) continue;
      const v = Number(/-?[\d.]+(?:E[-+]?\d+)?/i.exec((type === "IFCELEMENTQUANTITY" ? b[3] : b[2]) ?? "")?.[0]);
      if (v > 0) return v * m.unit;
    }
  }
  return 0;
}

// ---------- Reading ----------
type Space = LinearSpace & { outline: P2[]; y0: number; y1: number; level: number };

export function readLinear(
  m: Model,
  fixtures: Fixture[],
  floors: FloorLevel[],
  piecesOf: (id: number) => Iterable<Piece> | undefined,
  skip: Set<number>, // demolished elements
): LinearData {
  const { parent, typeOf, psets } = readRelations(m);
  const spaces: Space[] = [];
  m.ents.forEach((e, id) => {
    if (e.type !== "IFCSPACE" || skip.has(id)) return;
    const shape = footprint(piecesOf(id) ?? []);
    if (!shape) return;
    let p = parent.get(id);
    for (let n = 0; p !== undefined && n < 20 && m.ents.get(p)?.type !== "IFCBUILDINGSTOREY"; n++) p = parent.get(p);
    const storey = floors.find((f) => f.id === p) ?? floors.filter((f) => f.y <= shape.y0 + 0.4).pop();
    const a = argsOf(m, id);
    spaces.push({ id, name: text(a[7]) || text(a[2]) || `Space #${id}`, storey: storey?.name ?? "", level: storey?.y ?? shape.y0, ...shape });
  });
  spaces.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, undefined, { numeric: true }));

  // The space around a place. One it is really in comes before one it is just above or beside.
  const spaceAt = (p: V3): number => {
    const at: P2 = [p.x, -p.z];
    let best = { space: OUTSIDE, off: Infinity };
    for (const s of spaces) {
      if (p.y < s.y0 - 0.3 || p.y > s.y1 + 0.6) continue;
      const side = insideOf(at, s.outline) ? 0 : edgeDistance(at, s.outline);
      if (side > BESIDE) continue;
      const off = side * 10 + Math.max(0, s.y0 - p.y, p.y - s.y1);
      if (off < best.off) best = { space: s.id, off };
    }
    return best.space;
  };
  const ownSpace = (id: number): number | undefined => {
    let p = parent.get(id);
    for (let n = 0; p !== undefined && n < 20; n++) {
      const q = p;
      if (spaces.some((s) => s.id === q)) return q;
      p = parent.get(q);
    }
  };

  // Cuts a straight light where it crosses the edge of a space.
  function split(a: V3, b: V3, length: number): LinearPart[] {
    const at = (t: number): V3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    const cuts = [0, 1];
    const [px, py, dx, dy] = [a.x, -a.z, b.x - a.x, a.z - b.z];
    for (const { outline: o } of spaces)
      o.forEach(([x, y], i) => {
        const [x2, y2] = o[(i + 1) % o.length];
        const [ex, ey] = [x2 - x, y2 - y];
        const det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-9) return;
        const t = ((x - px) * ey - (y - py) * ex) / det;
        const u = ((x - px) * dy - (y - py) * dx) / det;
        if (t > 0 && t < 1 && u >= -1e-6 && u <= 1 + 1e-6) cuts.push(t);
      });
    cuts.sort((p, q) => p - q);
    const runs: { space: number; t0: number; t1: number }[] = [];
    for (let i = 1; i < cuts.length; i++) {
      const [t0, t1] = [cuts[i - 1], cuts[i]];
      if (t1 - t0 < 1e-9) continue;
      const space = spaceAt(at((t0 + t1) / 2));
      const last = runs[runs.length - 1];
      if (last && (last.space === space || (t1 - t0) * length < SLIVER)) last.t1 = t1;
      else if (last && (last.t1 - last.t0) * length < SLIVER) [last.space, last.t1] = [space, t1];
      else runs.push({ space, t0, t1 });
    }
    return runs.map(({ space, t0, t1 }) => ({ space, length: (t1 - t0) * length, a: at(t0), b: at(t1) }));
  }

  const lights: LinearLight[] = [];
  for (const f of fixtures) {
    if (f.kind !== "lights") continue;
    const t = typeOf.get(f.id);
    const type = t === undefined ? "" : text(argsOf(m, t)[2]);
    const own = text(argsOf(m, f.id)[2]);
    // The type decides; only what it leaves open is looked for in the name, tag and comment.
    const words = [type, `${own} ${f.tag} ${f.comment}`];
    const kind = words.map((w): LinearKind | null => (TRACK.test(w) ? "track" : STRIP.test(w) ? "strip" : null)).find((k) => k);
    const q = measure(piecesOf(f.id) ?? []);
    if (!q) continue;
    const straight = q.across < THIN;
    if (kind ? q.length < SHORTEST : q.length < LONG || !straight) continue;
    const written = straight ? 0 : lengthOf(m, psets, f.id);
    const length = written || q.length;
    const [a, b] = [v3(q.a), v3(q.b)];
    const inside = ownSpace(f.id);
    lights.push({
      id: f.id,
      kind: kind ?? "other",
      name: type || own || f.tag,
      length,
      straight,
      sure: straight || written > 0,
      a,
      b,
      // What the IFC says comes first; a bent one is not cut.
      parts: inside !== undefined || !straight ? [{ space: inside ?? spaceAt(f.at), length, a, b }] : split(a, b, length),
    });
  }
  return { lights, spaces: spaces.map(({ id, name, storey }) => ({ id, name, storey })) };
}
