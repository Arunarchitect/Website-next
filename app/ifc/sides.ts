// Distances along the wall from a switch board to what is next to it:
// an object or cross wall, or the end of the wall (corner, door opening).
import type { Box, V3 } from "./ifc-utils";

const REACH = 6; // metres
const OFF = [0.03, 0.08]; // metres in front of the wall; the second finds beds standing off the wall
const STEP = 0.1; // metres between checks for the end of the wall
const SAME_FACE = 0.05; // metres; a wall face further back than this is another surface
const ON_WALL = 0.15; // metres from the board to the wall it hangs on

export type Side = { a: V3; b: V3; mm: number };
type Hit = { t: number; nx: number; ny: number; nz: number } | null;
export type Cast = (o: V3, d: V3, max: number) => Hit;

const CEILING_REACH = 15; // metres to look for walls around a ceiling fixture

const along = (p: V3, d: V3, k: number): V3 => ({ x: p.x + d.x * k, y: p.y + d.y * k, z: p.z + d.z * k });

// `eye` tells on which side of the wall you are. Null if no wall was found from there.
export function sideDistances(cast: Cast, at: V3, boxes: Box[], eye: V3): Side[] | null {
  const half = Math.max(...boxes.map((b) => b.max.y - b.min.y)) / 2;
  let face: V3 | null = null;
  let n: V3 = { x: 0, y: 0, z: 0 };
  for (const dy of [half + 0.04, -half - 0.04, half + 0.15, 0]) {
    const p = { ...at, y: at.y + dy };
    const v = { x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z };
    const l = Math.hypot(v.x, v.y, v.z);
    if (l < 1e-6) continue;
    const d = { x: v.x / l, y: v.y / l, z: v.z / l };
    const hit = cast(eye, d, l + 1);
    const flat = hit && Math.hypot(hit.nx, hit.nz);
    if (!hit || !flat || flat < 0.98) continue;
    const q = along(eye, d, hit.t);
    n = { x: hit.nx / flat, y: 0, z: hit.nz / flat };
    const gap = (at.x - q.x) * n.x + (at.z - q.z) * n.z;
    if (Math.abs(gap) > ON_WALL) continue; // something standing in front
    face = along(at, n, -gap);
    break;
  }
  if (!face) return null;

  const start = face;
  return [1, -1].flatMap((sign) => {
    const t = { x: -n.z * sign, y: 0, z: n.x * sign };
    // Edge of the board on this side.
    const edge = Math.max(
      ...boxes.map((b) => {
        const cx = (b.min.x + b.max.x) / 2 - at.x;
        const cz = (b.min.z + b.max.z) / 2 - at.z;
        return cx * t.x + cz * t.z + (Math.abs(t.x) * (b.max.x - b.min.x) + Math.abs(t.z) * (b.max.z - b.min.z)) / 2;
      }),
    );
    const from = along(start, t, edge);
    let dist = Infinity;
    for (const off of OFF) dist = Math.min(dist, cast(along(from, n, off), t, REACH)?.t ?? Infinity);

    // Does the wall face go on this far along?
    const wall = (s: number) => {
      const hit = cast(along(along(from, t, s), n, OFF[0]), along({ x: 0, y: 0, z: 0 }, n, -1), OFF[0] + SAME_FACE);
      return !!hit;
    };
    const last = Math.min(dist, REACH);
    for (let s = STEP; s < last + STEP; s += STEP) {
      const to = Math.min(s, last - 0.002);
      if (to <= 0 || wall(to)) continue;
      let lo = Math.max(0, s - STEP);
      let hi = to;
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2;
        if (wall(mid)) lo = mid;
        else hi = mid;
      }
      dist = lo;
      break;
    }
    const mm = Math.round(dist * 1000);
    return Number.isFinite(dist) && mm > 0 ? [{ a: from, b: along(from, t, dist), mm }] : [];
  });
}

// Ceiling fixtures: from the centre to the nearest wall, in the two directions of the room.
// `walls` hits walls only. Several heights, so a door or window opening does not hide its wall.
export function ceilingDistances(walls: Cast, at: V3, floor: number): Side[] {
  const levels = [1.5, 2.3, at.y - floor - 0.1];
  const probe = (d: V3): Hit => {
    let best: Hit = null;
    for (const h of levels) {
      const hit = walls({ ...at, y: floor + h }, d, CEILING_REACH);
      if (hit && (!best || hit.t < best.t)) best = hit;
    }
    return best;
  };
  const nearest = (d: V3) => {
    const back = { x: -d.x, y: 0, z: -d.z };
    const a = probe(d);
    const b = probe(back);
    if (!a && !b) return null;
    return !b || (a && a.t <= b.t) ? { hit: a!, d } : { hit: b, d: back };
  };
  // The nearest wall sets the directions, so rooms at an angle are measured square to their walls.
  const first = [nearest({ x: 1, y: 0, z: 0 }), nearest({ x: 0, y: 0, z: 1 })]
    .filter((n) => n !== null)
    .sort((a, b) => a.hit.t - b.hit.t)[0];
  const flat = first ? Math.hypot(first.hit.nx, first.hit.nz) : 0;
  if (!first || flat < 0.9) return [];
  const u = { x: first.hit.nx / flat, y: 0, z: first.hit.nz / flat };
  return [u, { x: -u.z, y: 0, z: u.x }].flatMap((d) => {
    const n = nearest(d);
    return n ? [{ a: at, b: along(at, n.d, n.hit.t), mm: Math.round(n.hit.t * 1000) }] : [];
  });
}
