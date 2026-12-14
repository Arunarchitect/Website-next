import type { Renderer } from "@ifc-lite/renderer";
import type { V3 } from "./ifc-utils";

// All distances are in metres, times in seconds.
// ---- Body: average Indian adult male (~1.67 m tall) ----
const EYE = 1.57; // eye height above the floor
const HEAD = 1.65; // top of the head
const RADIUS = 0.25; // body half-width
const STEP = 0.5; // lower than this is simply walked over (stairs, kerbs, thresholds)
const STEP_DOWN = 0.6; // drops up to this stay "grounded" (stairs down)
const EDGE_DROP = 1.0; // you cannot walk off a drop deeper than this, or into empty space; jump to go down
const FOOT = 0.18; // ground is checked across the feet, so seams and small holes in a mesh do not drop you

// ---- Movement feel ----
const WALK_SPEED = 1.45; // m/s at normal speed
const ACCEL = 10; // how quickly you reach walking speed
const DECEL = 14; // how quickly you stop
const AIR_CONTROL = 7; // steering in the air (high enough to vault a low wall from a standstill)
const CLIMB_RATE = 12; // smoothing of the view going up/down steps
const MIN_CLIMB = 0.8; // m/s, so small steps never feel sluggish

// ---- Jump / fall ----
const GRAVITY = 9.8;
const MAX_FALL = 30;
const JUMP_HEIGHT = 0.7; // with STEP this clears obstacles of about 1.1 m
const COYOTE = 0.12; // grace time after walking off an edge, jump still works
const JUMP_BUFFER = 0.12; // a jump pressed just before landing still counts
const FALL_LIMIT = 2.5; // a longer drop puts you back where you last stood
const SAFE_EVERY = 0.25;
const SAFE_KEEP = 8;

// ---- Go through (button / G key) ----
const THROUGH_REACH = 1.6; // how far ahead a barrier is looked for
const THROUGH_MAX = 1.5; // thickest barrier you can pass
const THROUGH_TIME = 0.4; // seconds the pass-through glide takes

// ---- Camera polish ----
const BOB_AMP = 0.018; // head bob height (m). Set 0 to disable
const BOB_STRIDE = 0.72; // metres per step
const LAND_DIP = 0.02;
const LAND_DIP_MAX = 0.1;

// ---- Debugging ----
const DEBUG_WALK = true; // console diagnostics: filter the browser console by "[walk]"
// Set true to ignore downward-facing triangles when looking for ground (stops standing on undersides).
const GROUND_UP_ONLY = false;

const EPS = 1e-5;
const SAMPLES: [number, number][] = [
  [0, 0],
  ...Array.from({ length: 8 }, (_, i): [number, number] => [
    Math.cos((i * Math.PI) / 4) * FOOT,
    Math.sin((i * Math.PI) / 4) * FOOT,
  ]),
];
const DOWN: V3 = { x: 0, y: -1, z: 0 };
const UP: V3 = { x: 0, y: 1, z: 0 };
const DIRS8: V3[] = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  return { x: Math.cos(a), y: 0, z: Math.sin(a) };
});

// Body probes when moving: [height above the feet, sideways offset]. Knee ray sits just above step height.
const RAYS: [number, number][] = [
  [STEP + 0.05, 0],
  [0.85, 0],
  [1.2, 0],
  [HEAD, 0],
  [STEP + 0.05, RADIUS * 0.8],
  [STEP + 0.05, -RADIUS * 0.8],
  [1, RADIUS * 0.8],
  [1, -RADIUS * 0.8],
];
const PUSH_H = [STEP + 0.05, 1];
const ROOM_H = [STEP + 0.05, 1, HEAD];

type MeshLike = {
  expressId: number;
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
};
type Bounded = {
  id: number;
  pos: ArrayLike<number>;
  idx: ArrayLike<number>;
  min: [number, number, number];
  max: [number, number, number];
};
type Hit = { t: number; nx: number; ny: number; nz: number; id: number; back: boolean };
type Contact = { d: number; nx: number; nz: number };
type Glide = { t: number; fx: number; fy: number; fz: number; tx: number; ty: number; tz: number };

// Ray modes
const ANY = 0; // everything not ignored (ceiling check)
const SIDEWAYS = 1; // horizontal: floor-like things (slabs, coverings, tiles) only block if taller than a step
const GROUND = 2; // downwards: everything not ignored can be stood on

// ---- Geometry helpers (module level, no allocations in the hot path) ----
const BO = [0, 0, 0];
const BD = [0, 0, 0];
function hitsBox(o: V3, d: V3, b: Bounded, maxT: number) {
  BO[0] = o.x; BO[1] = o.y; BO[2] = o.z;
  BD[0] = d.x; BD[1] = d.y; BD[2] = d.z;
  let t0 = 0;
  let t1 = maxT;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(BD[k]) < 1e-9) {
      if (BO[k] < b.min[k] || BO[k] > b.max[k]) return false;
    } else {
      const inv = 1 / BD[k];
      let a = (b.min[k] - BO[k]) * inv;
      let c = (b.max[k] - BO[k]) * inv;
      if (a > c) {
        const s = a;
        a = c;
        c = s;
      }
      if (a > t0) t0 = a;
      if (c < t1) t1 = c;
      if (t0 > t1) return false;
    }
  }
  return true;
}

// Triangle normal of the last hit (not normalised), written by tri().
let sx = 0;
let sy = 0;
let sz = 0;

// Moller-Trumbore. Returns the hit distance, or -1.
function tri(p: ArrayLike<number>, ix: ArrayLike<number>, i: number, o: V3, d: V3): number {
  const a = ix[i] * 3;
  const b = ix[i + 1] * 3;
  const c = ix[i + 2] * 3;
  const e1x = p[b] - p[a];
  const e1y = p[b + 1] - p[a + 1];
  const e1z = p[b + 2] - p[a + 2];
  const e2x = p[c] - p[a];
  const e2y = p[c + 1] - p[a + 1];
  const e2z = p[c + 2] - p[a + 2];
  const px = d.y * e2z - d.z * e2y;
  const py = d.z * e2x - d.x * e2z;
  const pz = d.x * e2y - d.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-10) return -1;
  const inv = 1 / det;
  const tx = o.x - p[a];
  const ty = o.y - p[a + 1];
  const tz = o.z - p[a + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < -EPS || u > 1 + EPS) return -1;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
  if (v < -EPS || u + v > 1 + EPS) return -1;
  sx = e1y * e2z - e1z * e2y;
  sy = e1z * e2x - e1x * e2z;
  sz = e1x * e2y - e1y * e2x;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

export function createWalker(
  scene: ReturnType<Renderer["getScene"]>,
  camera: ReturnType<Renderer["getCamera"]>,
  ignored: () => Set<number>, // passed through completely (proxies, doors, voids, hidden...)
  host: HTMLElement,
  signal: AbortSignal,
  floors: () => Set<number> = () => new Set(), // slabs, coverings, tiles: stood on, block only if taller than a step
  notify: (msg: string) => void = () => {},
  describe: (id: number) => string = (id) => `#${id}`,
) {
  let vx = 0;
  let vz = 0;
  let fallSpeed = 0;
  let grounded = false;
  let fresh = true;
  let airTop = -Infinity;
  let offGround = 0;
  let jumpBuffer = 0;
  let sinceSafe = 0;
  let bobPhase = 0;
  let bobAmp = 0;
  let dip = 0;
  let lastOffset = 0; // camera offset we added last frame (bob + dip)
  let throughReq = false;
  let glide: Glide | null = null;
  const safe: V3[] = [];
  let dbgClock = 0;
  let edgeHit = false;
  let scanReq = false;
  let edgeMsgAt = 0;
  const log = (...a: unknown[]) => {
    if (DEBUG_WALK) console.log("[walk]", ...a);
  };
  const f2 = (n: number) => Math.round(n * 100) / 100;

  // ---- Mesh data, and a short list of the meshes near the player ----
  let meshes: Bounded[] | null = null;
  let cand: Bounded[] = [];

  // If the mesh data sits in a different frame from the camera (a shift), O is the correction:
  // scene position = mesh-data position + O. Measured against the renderer's own element boxes.
  let OX = 0;
  let OY = 0;
  let OZ = 0;
  const shiftO = (o: V3): V3 => (OX || OY || OZ ? { x: o.x - OX, y: o.y - OY, z: o.z - OZ } : o);
  const calib = { n: 0, agree: 0, dx: 0, dy: 0, dz: 0, applied: false };

  const toBox = (v: unknown): number[] | null => {
    const b = v as { min?: unknown; max?: unknown } | null;
    if (!b || !b.min || !b.max) return null;
    const arr = (q: unknown): number[] =>
      Array.isArray(q) || ArrayBuffer.isView(q)
        ? Array.from(q as ArrayLike<number>)
        : [(q as V3).x, (q as V3).y, (q as V3).z];
    const out = [...arr(b.min), ...arr(b.max)];
    return out.length === 6 && out.every((n) => Number.isFinite(n)) ? out : null;
  };

  function ensureMeshes() {
    if (meshes) return;
    meshes = buildMeshes();
    OX = OY = OZ = 0;
    calib.n = calib.agree = 0;
    calib.dx = calib.dy = calib.dz = 0;
    calib.applied = false;
    const sc = scene as unknown as { getEntityBoundingBox?: (id: number) => unknown };
    if (typeof sc.getEntityBoundingBox !== "function") return;
    const d: number[][] = [[], [], []];
    const every = Math.max(1, Math.floor(meshes.length / 80));
    for (let i = 0; i < meshes.length; i += every) {
      const m = meshes[i];
      let b: number[] | null = null;
      try {
        b = toBox(sc.getEntityBoundingBox(m.id));
      } catch {
        b = null;
      }
      if (!b) continue;
      for (let k = 0; k < 3; k++) d[k].push((b[k] + b[k + 3]) / 2 - (m.min[k] + m.max[k]) / 2);
    }
    if (d[0].length < 5) return;
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const mx = med(d[0]);
    const my = med(d[1]);
    const mz = med(d[2]);
    // elements made of several meshes will not agree, so use the median and count how many do
    const agree = d[0].filter(
      (v, i) => Math.abs(v - mx) < 0.05 && Math.abs(d[1][i] - my) < 0.05 && Math.abs(d[2][i] - mz) < 0.05,
    ).length;
    calib.n = d[0].length;
    calib.agree = agree;
    calib.dx = mx;
    calib.dy = my;
    calib.dz = mz;
    if (Math.hypot(mx, my, mz) > 0.05 && agree >= d[0].length * 0.5) {
      OX = mx;
      OY = my;
      OZ = mz;
      calib.applied = true;
    }
  }

  function buildMeshes(): Bounded[] {
    const out: Bounded[] = [];
    const source = (scene as unknown as { iterateMeshData: () => Iterable<MeshLike> }).iterateMeshData();
    for (const m of source) {
      const pos = m.positions;
      if (!pos || pos.length < 9 || !m.indices) continue;
      const min: [number, number, number] = [Infinity, Infinity, Infinity];
      const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i + 2 < pos.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = pos[i + k];
          if (v < min[k]) min[k] = v;
          if (v > max[k]) max[k] = v;
        }
      }
      out.push({ id: m.expressId, pos, idx: m.indices, min, max });
    }
    return out;
  }

  // Only meshes within `m` metres (sideways) of the player are tested by the rays.
  function near(x: number, z: number, m = 4) {
    ensureMeshes();
    const px = x - OX;
    const pz = z - OZ;
    cand = meshes!.filter((b) => b.max[0] >= px - m && b.min[0] <= px + m && b.max[2] >= pz - m && b.min[2] <= pz + m);
  }

  function eligible(m: Bounded, skip: Set<number>, flo: Set<number>, mode: number, lim: number) {
    if (skip.has(m.id)) return false;
    // Floor-like things (slabs, coverings, tiles) never snag you sideways unless they rise above step height.
    if (mode === SIDEWAYS && flo.has(m.id) && m.max[1] + OY <= lim) return false;
    return true;
  }

  // Nearest hit along the ray (direction must be unit length), with the surface normal facing the ray origin.
  function cast(o: V3, d: V3, skip: Set<number>, flo: Set<number>, mode: number, lim: number): Hit | null {
    o = shiftO(o);
    let best = Infinity;
    let bx = 0;
    let by = 0;
    let bz = 0;
    let bid = -1;
    for (const m of cand) {
      if (!eligible(m, skip, flo, mode, lim) || !hitsBox(o, d, m, best)) continue;
      const p = m.pos;
      const ix = m.idx;
      for (let i = 0; i + 2 < ix.length; i += 3) {
        const t = tri(p, ix, i, o, d);
        if (t > 1e-4 && t < best && !(mode === GROUND && GROUND_UP_ONLY && sy < 0)) {
          best = t;
          bx = sx;
          by = sy;
          bz = sz;
          bid = m.id;
        }
      }
    }
    if (best === Infinity) return null;
    const l = Math.hypot(bx, by, bz) || 1;
    let nx = bx / l;
    let ny = by / l;
    let nz = bz / l;
    const back = nx * d.x + ny * d.y + nz * d.z > 0; // true: the ray hit the inside face of a surface
    if (back) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    return { t: best, nx, ny, nz, id: bid, back };
  }

  // Every crossing along a horizontal ray up to maxT, sorted. Used to find the far side of a wall.
  function castAll(o: V3, d: V3, maxT: number, skip: Set<number>, flo: Set<number>, lim: number): number[] {
    o = shiftO(o);
    const out: number[] = [];
    for (const m of cand) {
      if (!eligible(m, skip, flo, SIDEWAYS, lim) || !hitsBox(o, d, m, maxT)) continue;
      const mine: number[] = [];
      const p = m.pos;
      const ix = m.idx;
      for (let i = 0; i + 2 < ix.length; i += 3) {
        const t = tri(p, ix, i, o, d);
        if (t > 1e-4 && t <= maxT) mine.push(t);
      }
      mine.sort((a, b) => a - b);
      let last = -1;
      for (const t of mine) {
        if (last < 0 || t - last > 0.004) out.push(t); // a seam between two triangles counts once
        last = t;
      }
    }
    return out.sort((a, b) => a - b);
  }

  // ---- Jump / Go-through buttons and keys ----
  const jump = () => {
    jumpBuffer = JUMP_BUFFER;
  };
  const goThrough = () => {
    throughReq = true;
  };

  const baseStyle =
    "position:absolute;bottom:calc(var(--dock, 16px) + 110px);width:64px;height:64px;border-radius:50%;z-index:6;display:none;touch-action:none;";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ifc-glass ifc-jump";
  button.textContent = "Jump";
  button.title = "Jump (Space)";
  button.style.cssText = baseStyle + "right:12px";
  button.onpointerdown = (e) => {
    e.preventDefault();
    jump();
  };

  const passBtn = document.createElement("button");
  passBtn.type = "button";
  passBtn.className = "ifc-glass ifc-through";
  passBtn.innerHTML = "Go<br>through";
  passBtn.title = "Go through (G)";
  passBtn.style.cssText = baseStyle + "right:88px;font-size:11px;line-height:1.15;padding:0";
  passBtn.onpointerdown = (e) => {
    e.preventDefault();
    goThrough();
  };

  host.appendChild(button);
  host.appendChild(passBtn);

  window.addEventListener(
    "keydown",
    (e) => {
      if (button.style.display === "none") return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.code === "Space") jump();
      else if (e.code === "KeyG") goThrough();
      else if (DEBUG_WALK && e.code === "KeyB") scanReq = true;
    },
    { signal },
  );
  signal.addEventListener("abort", () => {
    button.remove();
    passBtn.remove();
  });

  // ---- Ground, safe spots, collision ----

  // Height of the surface under (x, z), looking down from height y.
  function ground(x: number, y: number, z: number, skip: Set<number>, flo: Set<number>): number | null {
    // Highest surface under any of the foot samples: a gap narrower than the body is bridged.
    let top: number | null = null;
    for (const [ox, oz] of SAMPLES) {
      const h = cast({ x: x + ox, y, z: z + oz }, DOWN, skip, flo, GROUND, 0);
      if (h) {
        const gy = y - h.t;
        if (top === null || gy > top) top = gy;
      }
    }
    return top;
  }

  function remember(x: number, y: number, z: number, dt: number) {
    sinceSafe += dt;
    if (safe.length === 0 || sinceSafe >= SAFE_EVERY) {
      sinceSafe = 0;
      safe.push({ x, y, z });
      if (safe.length > SAFE_KEEP) safe.shift();
    }
  }

  // What is in the way when moving `dist` along (dx, dz)? Returns the nearest contact and the wall normal.
  function probe(eye: V3, feetY: number, dx: number, dz: number, dist: number, skip: Set<number>, flo: Set<number>) {
    const dir = { x: dx, y: 0, z: dz };
    const lim = feetY + STEP + 0.05;
    let best: Contact | null = null;
    for (const [h, side] of RAYS) {
      const o = { x: eye.x - dz * side, y: feetY + h, z: eye.z + dx * side };
      const hit = cast(o, dir, skip, flo, SIDEWAYS, lim);
      if (!hit || hit.t >= dist + RADIUS) continue;
      if (best && hit.t >= best.d) continue;
      let nx = hit.nx;
      let nz = hit.nz;
      const nl = Math.hypot(nx, nz);
      if (nl < 0.2) {
        nx = -dx; // a face seen edge-on: treat as head-on
        nz = -dz;
      } else {
        nx /= nl;
        nz /= nl;
      }
      if (nx * dx + nz * dz > 0) {
        nx = -nx;
        nz = -nz;
      }
      best = { d: hit.t, nx, nz };
    }
    return best;
  }

  // Move by the current velocity, stopping at walls and sliding along them. Returns the distance covered.
  function slideMove(eye: V3, feet: number, dt: number, skip: Set<number>, flo: Set<number>) {
    let rx = vx * dt;
    let rz = vz * dt;
    let moved = 0;
    // Move by (ax, az) unless that would walk you off the edge of the world or down a deep drop.
    const step = (ax: number, az: number) => {
      if (grounded && (ax !== 0 || az !== 0)) {
        const g = ground(eye.x + ax, feet + STEP, eye.z + az, skip, flo);
        if (g === null || g < feet - EDGE_DROP) {
          edgeHit = true;
          return false;
        }
      }
      eye.x += ax;
      eye.z += az;
      return true;
    };
    for (let it = 0; it < 3; it++) {
      const L = Math.hypot(rx, rz);
      if (L < 1e-6) break;
      const dx = rx / L;
      const dz = rz / L;
      const c = probe(eye, feet, dx, dz, L, skip, flo);
      if (!c) {
        const x0 = eye.x;
        const z0 = eye.z;
        if (!step(rx, rz)) {
          // at an edge: slide along it instead of stopping dead
          if (!step(rx, 0)) vx = 0;
          if (!step(0, rz)) vz = 0;
        }
        moved += Math.hypot(eye.x - x0, eye.z - z0);
        break;
      }
      // walk up to the wall, then slide the rest of the move along it
      const adv = Math.min(L, Math.max(0, c.d - RADIUS - 0.005));
      if (adv > 0 && !step(dx * adv, dz * adv)) {
        vx = vz = 0;
        break;
      }
      moved += adv;
      const into = dx * c.nx + dz * c.nz;
      const remain = L - adv;
      rx = (dx - c.nx * into) * remain;
      rz = (dz - c.nz * into) * remain;
      const vInto = vx * c.nx + vz * c.nz;
      if (vInto < 0) {
        vx -= c.nx * vInto;
        vz -= c.nz * vInto;
      }
    }
    return moved;
  }

  // If the body has ended up inside a wall (oblique corners, spawning), ease it back out.
  function pushOut(eye: V3, feet: number, skip: Set<number>, flo: Set<number>) {
    const lim = feet + STEP + 0.05;
    let worst = 0;
    let px = 0;
    let pz = 0;
    for (const d of DIRS8) {
      for (const h of PUSH_H) {
        const hit = cast({ x: eye.x, y: feet + h, z: eye.z }, d, skip, flo, SIDEWAYS, lim);
        if (hit && hit.t < RADIUS - 0.02) {
          const pen = RADIUS - 0.02 - hit.t;
          if (pen > worst) {
            worst = pen;
            px = -d.x;
            pz = -d.z;
          }
        }
      }
    }
    if (worst > 0) {
      const k = Math.min(worst, 0.06);
      eye.x += px * k;
      eye.z += pz * k;
    }
  }

  // ---- Go through ----

  // Is there room to stand at (x, z) on a floor at height g?
  function roomAt(x: number, z: number, g: number, skip: Set<number>, flo: Set<number>) {
    const lim = g + STEP + 0.05;
    for (const d of DIRS8) {
      for (const h of ROOM_H) {
        const hit = cast({ x, y: g + h, z }, d, skip, flo, SIDEWAYS, lim);
        if (hit && hit.t < RADIUS - 0.02) return false;
      }
    }
    const up = cast({ x, y: g + 0.1, z }, UP, skip, flo, ANY, 0);
    return !(up && up.t < HEAD);
  }

  // Find a standing spot on the far side of whatever is ahead (wall, window, glass, column...).
  function planThrough(eye: V3, feet: number, fx: number, fz: number, skip: Set<number>, flo: Set<number>) {
    near(eye.x, eye.z, 6);
    const dir: V3 = { x: fx, y: 0, z: fz };
    const lim = feet + STEP + 0.05;
    let ts: number[] = [];
    for (const h of [1.0, 0.7, 1.3]) {
      const all = castAll({ x: eye.x, y: feet + h, z: eye.z }, dir, THROUGH_REACH + THROUGH_MAX + 1, skip, flo, lim);
      if (all.length > 0 && all[0] <= THROUGH_REACH) {
        ts = all;
        break;
      }
    }
    if (ts.length === 0) return "Nothing ahead to go through";

    // Crossings alternate: in a solid, out of it. The far side starts after an even count of crossings.
    const first = ts[0];
    let exit = -1;
    let thick = false;
    for (let i = 0; i < ts.length; i++) {
      if (ts[i] - first > THROUGH_MAX) {
        thick = true;
        break;
      }
      if (i % 2 === 1) {
        const next = i + 1 < ts.length ? ts[i + 1] : Infinity;
        if (next - ts[i] >= 2 * RADIUS + 0.1) {
          exit = ts[i];
          break;
        }
      }
    }
    if (exit < 0) {
      if (thick) return "Too thick to go through";
      exit = first; // a single surface with no thickness
    }

    for (let extra = 0; extra <= 0.6; extra += 0.1) {
      const u = exit + RADIUS + 0.06 + extra;
      const x = eye.x + fx * u;
      const z = eye.z + fz * u;
      const g = ground(x, feet + STEP, z, skip, flo);
      if (g === null || g > feet + STEP || g < feet - STEP_DOWN) continue;
      if (!roomAt(x, z, g, skip, flo)) continue;
      return { x, y: g, z };
    }
    return "No room on the other side";
  }

  // ---- Debug helpers ----
  // Every surface straight below (x, y, z), nearest first.
  function vertical(x: number, y: number, z: number, skip: Set<number>) {
    const out: { t: number; id: number; up: boolean }[] = [];
    const o = shiftO({ x, y, z });
    for (const m of cand) {
      if (skip.has(m.id) || !hitsBox(o, DOWN, m, 1e5)) continue;
      for (let i = 0; i + 2 < m.idx.length; i += 3) {
        const t = tri(m.pos, m.idx, i, o, DOWN);
        if (t > 1e-4) out.push({ t, id: m.id, up: sy > 0 });
      }
    }
    return out.sort((a, b) => a.t - b.t);
  }
  const hitsText = (x: number, y: number, z: number, skip: Set<number>) =>
    vertical(x, y, z, skip)
      .slice(0, 8)
      .map((h) => `y=${f2(y - h.t)}  ${h.up ? "top face" : "UNDERSIDE"}  ${describe(h.id)}`);

  function dumpStart(eye: V3, t: V3, skip: Set<number>, flo: Set<number>) {
    ensureMeshes();
    const all = meshes!;
    const mn = [Infinity, Infinity, Infinity];
    const mx = [-Infinity, -Infinity, -Infinity];
    for (const m of all) {
      for (let k = 0; k < 3; k++) {
        if (m.min[k] < mn[k]) mn[k] = m.min[k];
        if (m.max[k] > mx[k]) mx[k] = m.max[k];
      }
    }
    console.group("[walk] START (copy everything in this group)");
    console.log("camera eye   ", f2(eye.x), f2(eye.y), f2(eye.z));
    console.log("camera target", f2(t.x), f2(t.y), f2(t.z));
    console.log("meshes", all.length, "| near player", cand.length, "| ignored ids", skip.size, "| floor-like ids", flo.size);
    console.log("MESH-DATA bounds  min", mn.map(f2), "max", mx.map(f2));
    console.log(
      "FRAME CHECK vs renderer boxes: samples", calib.n, "| agree", calib.agree,
      "| median offset", f2(calib.dx), f2(calib.dy), f2(calib.dz),
      "| correction applied:", calib.applied,
    );
    try {
      console.log("SCENE bounds      ", JSON.stringify(scene.getBounds()));
    } catch (e) {
      console.log("scene.getBounds failed", e);
    }
    console.log("surfaces straight below the camera (nearest first):");
    console.log(hitsText(eye.x, eye.y, eye.z, skip).join("\n") || "  none (nothing within 4 m sideways)");
    near(t.x, t.z);
    console.log("surfaces straight below the target point:");
    console.log(hitsText(t.x, eye.y, t.z, skip).join("\n") || "  none");
    near(eye.x, eye.z);
    console.groupEnd();
  }

  // B key: list everything in front of you at waist height, and why it does or does not block.
  function scanAhead(eye: V3, feet: number, fx: number, fz: number, skip: Set<number>, flo: Set<number>) {
    ensureMeshes();
    const dir: V3 = { x: fx, y: 0, z: fz };
    const o = shiftO({ x: eye.x, y: feet + 1, z: eye.z });
    const sc = scene as unknown as { getEntityBoundingBox?: (id: number) => unknown };
    const lim = feet + STEP + 0.05;
    const rows: { t: number; m: Bounded }[] = [];
    for (const m of meshes!) {
      if (!hitsBox(o, dir, m, 6)) continue;
      let best = Infinity;
      for (let i = 0; i + 2 < m.idx.length; i += 3) {
        const t = tri(m.pos, m.idx, i, o, dir);
        if (t > 1e-4 && t < best) best = t;
      }
      if (best < 6) rows.push({ t: best, m });
    }
    rows.sort((a, b) => a.t - b.t);
    console.group("[walk] AHEAD (waist height, nearest first)");
    console.log("you at", f2(eye.x), f2(feet), f2(eye.z), "| facing", f2(fx), f2(fz),
      "| frame offset", f2(OX), f2(OY), f2(OZ), "| walls near you:", cand.length);
    if (rows.length === 0) console.log("nothing at all within 6 m ahead");
    for (const r of rows.slice(0, 8)) {
      const id = r.m.id;
      const ign = skip.has(id);
      const fl = flo.has(id) && r.m.max[1] + OY <= lim;
      let sceneBox = "n/a";
      try {
        const b = sc.getEntityBoundingBox ? toBox(sc.getEntityBoundingBox(id)) : null;
        if (b) sceneBox = b.map(f2).join(",");
      } catch {
        /* ignore */
      }
      console.log(
        `${f2(r.t)} m  ${describe(id)}  =>`,
        ign ? "PASSABLE (ignored or hidden)" : fl ? "low floor-like (does not block)" : "BLOCKS",
        "| in near list:", cand.includes(r.m),
        "| renderer box [", sceneBox, "] mesh box [", [...r.m.min, ...r.m.max].map(f2).join(","), "]",
      );
    }
    console.groupEnd();
  }

  const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

  function update(mx: number, my: number, speedFactor: number, dt: number) {
    const p = camera.getPosition();
    const t = camera.getTarget();
    // Remove last frame's head-bob so it never accumulates in the real position.
    const eye = { x: p.x, y: p.y - lastOffset, z: p.z };
    const look = { x: t.x - p.x, y: t.y - p.y, z: t.z - p.z };
    const flat = Math.hypot(look.x, look.z) || 1;
    const fx = look.x / flat;
    const fz = look.z / flat;
    const skip = ignored();
    const flo = floors();

    if (fresh) {
      fresh = false;
      near(eye.x, eye.z);
      if (DEBUG_WALK) dumpStart(eye, t, skip, flo);
      let g = ground(eye.x, eye.y, eye.z, skip, flo);
      log("start ground found at y =", g === null ? "none under camera" : f2(g));
      if (g === null) {
        near(t.x, t.z);
        const g2 = ground(t.x, eye.y, t.z, skip, flo);
        log("fallback: ground under the target =", g2 === null ? "none" : f2(g2));
        if (g2 !== null) {
          eye.x = t.x;
          eye.z = t.z;
          g = g2;
        }
      }
      look.y = 0;
      safe.length = 0;
      sinceSafe = 0;
      vx = vz = 0;
      if (g !== null) {
        eye.y = g + EYE;
        grounded = true;
        fallSpeed = 0;
        airTop = -Infinity;
        offGround = 0;
        remember(eye.x, g, eye.z, 0);
      }
    }
    near(eye.x, eye.z);

    let feet = eye.y - EYE;

    if (scanReq) {
      scanReq = false;
      scanAhead(eye, feet, fx, fz, skip, flo);
    }

    // ---------- Go through ----------
    if (throughReq) {
      throughReq = false;
      if (glide) {
        // already passing through
      } else if (!grounded) {
        notify("Land first, then go through");
      } else {
        const plan = planThrough(eye, feet, fx, fz, skip, flo);
        if (typeof plan === "string") {
          notify(plan);
        } else {
          glide = { t: 0, fx: eye.x, fy: feet, fz: eye.z, tx: plan.x, ty: plan.y, tz: plan.z };
          vx = vz = 0;
        }
      }
      near(eye.x, eye.z);
    }

    if (glide) {
      glide.t += dt;
      const k = Math.min(1, glide.t / THROUGH_TIME);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      eye.x = glide.fx + (glide.tx - glide.fx) * e;
      eye.z = glide.fz + (glide.tz - glide.fz) * e;
      feet = glide.fy + (glide.ty - glide.fy) * e;
      vx = vz = 0;
      if (k >= 1) {
        remember(glide.tx, glide.ty, glide.tz, 0);
        glide = null;
        grounded = true;
        fallSpeed = 0;
        airTop = -Infinity;
        offGround = 0;
      }
      lastOffset = 0;
      eye.y = feet + EYE;
      camera.setPosition(eye.x, eye.y, eye.z);
      camera.setTarget(eye.x + look.x, eye.y + look.y, eye.z + look.z);
      return;
    }

    // ---------- Horizontal: smooth acceleration, then stop at / slide along walls ----------
    const wx = fx * my - fz * mx;
    const wz = fz * my + fx * mx;
    const amount = Math.min(1, Math.hypot(wx, wz));
    const targetSpeed = WALK_SPEED * speedFactor * amount;
    const dirLen = Math.hypot(wx, wz) || 1;
    const tvx = (wx / dirLen) * targetSpeed;
    const tvz = (wz / dirLen) * targetSpeed;
    const rate = !grounded ? AIR_CONTROL : amount > 0 ? ACCEL : DECEL;
    const k = damp(rate, dt);
    vx += (tvx - vx) * k;
    vz += (tvz - vz) * k;
    if (Math.hypot(vx, vz) < 0.02 && amount === 0) vx = vz = 0;

    let moved = 0;
    if (vx !== 0 || vz !== 0) {
      moved = slideMove(eye, feet, dt, skip, flo);
      pushOut(eye, feet, skip, flo);
      if (edgeHit) {
        edgeHit = false;
        const now = performance.now();
        if (now - edgeMsgAt > 4000) {
          edgeMsgAt = now;
          notify("No ground ahead. Jump to drop down.");
          log("edge guard stopped a move at feet", f2(feet));
        }
      }
    }

    // ---------- Vertical ----------
    const floor = ground(eye.x, feet + STEP, eye.z, skip, flo);
    const climbRate = CLIMB_RATE * Math.max(1, speedFactor);
    const minClimb = MIN_CLIMB * Math.max(1, speedFactor);

    if (grounded) {
      if (floor !== null && floor >= feet - STEP_DOWN) {
        offGround = 0;
        const change = floor - feet;
        const step = Math.max(Math.abs(change) * damp(climbRate, dt), Math.min(Math.abs(change), minClimb * dt));
        feet += Math.sign(change) * Math.min(Math.abs(change), step);
        remember(eye.x, feet, eye.z, dt);
      } else {
        // ground is gone: coyote time, then fall
        offGround += dt;
        if (offGround > COYOTE) {
          log("ground lost: feet", f2(feet), "floor", floor === null ? "none" : f2(floor));
          grounded = false;
          fallSpeed = 0;
          airTop = feet;
        }
      }
    }

    // Jump (works while grounded, including coyote time)
    if (jumpBuffer > 0) {
      jumpBuffer -= dt;
      if (grounded || (offGround > 0 && offGround <= COYOTE)) {
        fallSpeed = -Math.sqrt(2 * GRAVITY * JUMP_HEIGHT); // negative = upwards
        grounded = false;
        airTop = -Infinity;
        jumpBuffer = 0;
        offGround = 0;
      }
    }

    let landedSpeed = 0;
    if (!grounded) {
      if (floor === null && safe.length === 0) {
        fallSpeed = 0; // nothing to land on and nowhere to return to: hover
      } else {
        fallSpeed = Math.min(MAX_FALL, fallSpeed + GRAVITY * dt);
        if (fallSpeed < 0) {
          const up = cast({ x: eye.x, y: feet + EYE, z: eye.z }, UP, skip, flo, ANY, 0);
          if (up && up.t < -fallSpeed * dt + 0.15) fallSpeed = 0; // bump head on ceiling
        }
        const next = feet - fallSpeed * dt;
        if (fallSpeed > 0 && floor !== null && next <= floor) {
          landedSpeed = fallSpeed;
          // landing on something slightly higher (a low wall top): the grounded branch eases you up
          if (floor <= feet) feet = floor;
          grounded = true;
          fallSpeed = 0;
          airTop = -Infinity;
          offGround = 0;
          remember(eye.x, feet, eye.z, dt);
        } else {
          feet = next;
          airTop = Math.max(airTop, feet);
        }
        // A long drop is almost always a hole in the model: go back to where you stood.
        if (!grounded && airTop - feet > FALL_LIMIT && safe.length > 0) {
          const s = safe[0];
          log("long fall: put back at y =", f2(s.y), "from feet", f2(feet));
          eye.x = s.x;
          eye.z = s.z;
          feet = s.y;
          fallSpeed = 0;
          grounded = true;
          airTop = -Infinity;
          offGround = 0;
          vx = vz = 0;
          safe.splice(1);
        }
      }
    }

    // ---------- Camera polish: head bob + landing dip ----------
    if (landedSpeed > 2) dip = -Math.min(LAND_DIP_MAX, (landedSpeed - 2) * LAND_DIP);
    dip += (0 - dip) * damp(10, dt);
    const hSpeed = moved / Math.max(dt, 1e-6);
    const bobTarget = grounded && BOB_AMP > 0 ? Math.min(1, hSpeed / 1.2) : 0;
    bobAmp += (bobTarget - bobAmp) * damp(8, dt);
    if (grounded) bobPhase += (moved / BOB_STRIDE) * Math.PI * 2;
    const offset = Math.sin(bobPhase) * BOB_AMP * bobAmp + dip;
    lastOffset = offset;

    if (DEBUG_WALK) {
      dbgClock += dt;
      if (dbgClock >= 0.5) {
        dbgClock = 0;
        const g = cast({ x: eye.x, y: feet + STEP, z: eye.z }, DOWN, skip, flo, GROUND, 0);
        log(
          grounded ? "GROUNDED" : "AIR",
          "| feet", f2(feet),
          "| floor", floor === null ? "NONE" : f2(floor),
          "| standing on:", g ? `${describe(g.id)}${g.back ? "  (BACKFACE / underside!)" : ""}` : "nothing",
          "| fall", f2(fallSpeed),
          "| safe spots", safe.length,
        );
      }
    }

    eye.y = feet + EYE;
    camera.setPosition(eye.x, eye.y + offset, eye.z);
    camera.setTarget(eye.x + look.x, eye.y + offset + look.y, eye.z + look.z);
  }

  return {
    update,
    goThrough,
    reset(mode: string) {
      const on = mode === "walk";
      button.style.display = on ? "" : "none";
      passBtn.style.display = on ? "" : "none";
      vx = vz = 0;
      fallSpeed = 0;
      grounded = false;
      fresh = true;
      airTop = -Infinity;
      offGround = 0;
      jumpBuffer = 0;
      throughReq = false;
      glide = null;
      sinceSafe = 0;
      bobAmp = 0;
      dip = 0;
      lastOffset = 0;
      safe.length = 0;
      meshes = null;
      cand = [];
    },
  };
}