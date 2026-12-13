import type { Renderer } from "@ifc-lite/renderer";
import type { V3 } from "./ifc-utils";

// All distances are in metres.
const EYE = 1.6; // eye height above the floor
const RADIUS = 0.3; // body half-width
const STEP = 0.6; // anything lower than this is climbed, anything higher blocks
const GRAVITY = 9.8;
const MAX_FALL = 30;
const JUMP_HEIGHT = 0.8; // with STEP this clears obstacles of about 1 m
const WALK_SPEED = 2.2; // m/s at normal speed
const CLIMB_SPEED = 2.5; // how fast the view rises or drops on a step
// Directions tried when the way is blocked, so you slide along walls at any angle.
const SLIDE = [0, 30, -30, 60, -60, 80, -80].map((d) => (d * Math.PI) / 180);

// Minimal shape of the mesh data we need (matches ifc-lite's MeshData fields).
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

export function createWalker(
  scene: ReturnType<Renderer["getScene"]>,
  camera: ReturnType<Renderer["getCamera"]>,
  ignored: () => Set<number>,
  host: HTMLElement,
  signal: AbortSignal,
) {
  let fallSpeed = 0;
  let grounded = false;
  let fresh = true;

  // ---- Ray casting against mesh data (the scene has no raycast method) ----
  let meshes: Bounded[] | null = null;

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

  // Ray vs box (slab test). Returns true if the ray hits within maxT.
  function hitsBox(o: V3, d: V3, b: Bounded, maxT: number) {
    let t0 = 0;
    let t1 = maxT;
    const oo = [o.x, o.y, o.z];
    const dd = [d.x, d.y, d.z];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(dd[k]) < 1e-9) {
        if (oo[k] < b.min[k] || oo[k] > b.max[k]) return false;
      } else {
        const inv = 1 / dd[k];
        let a = (b.min[k] - oo[k]) * inv;
        let c = (b.max[k] - oo[k]) * inv;
        if (a > c) [a, c] = [c, a];
        if (a > t0) t0 = a;
        if (c < t1) t1 = c;
        if (t0 > t1) return false;
      }
    }
    return true;
  }

  // Nearest hit distance along the ray, or null. Directions must be unit length.
  function raycast(o: V3, d: V3, skip: Set<number>): number | null {
    if (!meshes) meshes = buildMeshes();
    let best = Infinity;
    for (const m of meshes) {
      if (skip.has(m.id) || !hitsBox(o, d, m, best)) continue;
      const p = m.pos;
      const ix = m.idx;
      for (let i = 0; i + 2 < ix.length; i += 3) {
        const a = ix[i] * 3;
        const b = ix[i + 1] * 3;
        const c = ix[i + 2] * 3;
        const e1x = p[b] - p[a];
        const e1y = p[b + 1] - p[a + 1];
        const e1z = p[b + 2] - p[a + 2];
        const e2x = p[c] - p[a];
        const e2y = p[c + 1] - p[a + 1];
        const e2z = p[c + 2] - p[a + 2];
        // Moller-Trumbore
        const px = d.y * e2z - d.z * e2y;
        const py = d.z * e2x - d.x * e2z;
        const pz = d.x * e2y - d.y * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-10) continue;
        const inv = 1 / det;
        const tx = o.x - p[a];
        const ty = o.y - p[a + 1];
        const tz = o.z - p[a + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y;
        const qy = tz * e1x - tx * e1z;
        const qz = tx * e1y - ty * e1x;
        const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t > 1e-4 && t < best) best = t;
      }
    }
    return best === Infinity ? null : best;
  }

  const jump = () => {
    if (!grounded) return;
    fallSpeed = -Math.sqrt(2 * GRAVITY * JUMP_HEIGHT); // negative = upwards
    grounded = false;
  };
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ifc-glass ifc-jump";
  button.textContent = "Jump";
  button.style.cssText =
    "position:absolute;right:12px;bottom:calc(var(--dock, 16px) + 110px);width:64px;height:64px;border-radius:50%;z-index:6;display:none;touch-action:none";
  button.onpointerdown = jump;
  host.appendChild(button);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.code === "Space" && button.style.display !== "none") jump();
    },
    { signal },
  );
  signal.addEventListener("abort", () => button.remove());

  const cast = (o: V3, d: V3, skip: Set<number>) => raycast(o, d, skip);
  const down = (x: number, y: number, z: number, skip: Set<number>) => {
    const d = cast({ x, y, z }, { x: 0, y: -1, z: 0 }, skip);
    return d === null ? null : y - d;
  };

  // Is there anything within `reach` in direction (dx, dz)?
  function blocked(eye: V3, dx: number, dz: number, dist: number, skip: Set<number>) {
    const feet = eye.y - EYE;
    const dir = { x: dx, y: 0, z: dz };
    const hit = (height: number, side: number) => {
      const o = { x: eye.x - dz * side, y: feet + height, z: eye.z + dx * side };
      const d = cast(o, dir, skip);
      return d !== null && d < dist + RADIUS;
    };
    // knee, waist and head height, plus both shoulders
    return (
      hit(STEP + 0.05, 0) || hit(1, 0) || hit(EYE, 0) || hit(1, RADIUS * 0.8) || hit(1, -RADIUS * 0.8)
    );
  }

  function update(mx: number, my: number, speedFactor: number, dt: number) {
    const p = camera.getPosition();
    const t = camera.getTarget();
    const eye = { x: p.x, y: p.y, z: p.z };
    const look = { x: t.x - p.x, y: t.y - p.y, z: t.z - p.z };
    const flat = Math.hypot(look.x, look.z) || 1;
    const fx = look.x / flat;
    const fz = look.z / flat;
    const skip = ignored();

    if (fresh) {
      fresh = false;
      // Outside the model? Drop onto what you were looking at instead.
      if (down(eye.x, eye.y, eye.z, skip) === null && down(t.x, eye.y, t.z, skip) !== null) {
        eye.x = t.x;
        eye.z = t.z;
      }
      look.y = 0; // look level
    }

    // Horizontal movement: stick forward/right relative to where you look.
    const wx = fx * my - fz * mx;
    const wz = fz * my + fx * mx;
    const amount = Math.min(1, Math.hypot(wx, wz));
    if (amount > 0) {
      const dist = WALK_SPEED * speedFactor * amount * dt;
      const heading = Math.atan2(wz, wx);
      for (const turn of SLIDE) {
        const dx = Math.cos(heading + turn);
        const dz = Math.sin(heading + turn);
        const len = dist * Math.cos(turn);
        if (!blocked(eye, dx, dz, len, skip)) {
          eye.x += dx * len;
          eye.z += dz * len;
          break;
        }
      }
    }

    // Vertical: look for a floor from step height downwards.
    let feet = eye.y - EYE;
    const floor = down(eye.x, feet + STEP, eye.z, skip);
    if (floor === null) {
      fallSpeed = 0; // nothing below: hover instead of falling forever
      grounded = false;
    } else if (fallSpeed >= 0 && floor >= feet - (grounded ? STEP : 0.01)) {
      // on the floor, stepping up or stepping down
      const change = floor - feet;
      feet += Math.sign(change) * Math.min(Math.abs(change), CLIMB_SPEED * dt);
      fallSpeed = 0;
      grounded = true;
    } else {
      grounded = false;
      fallSpeed = Math.min(MAX_FALL, fallSpeed + GRAVITY * dt);
      const next = feet - fallSpeed * dt;
      feet = fallSpeed > 0 ? Math.max(floor, next) : next; // only land on the way down
    }
    eye.y = feet + EYE;

    camera.setPosition(eye.x, eye.y, eye.z);
    camera.setTarget(eye.x + look.x, eye.y + look.y, eye.z + look.z);
  }

  return {
    update,
    reset(mode: string) {
      button.style.display = mode === "walk" ? "" : "none";
      fallSpeed = 0;
      grounded = false;
      fresh = true;
      meshes = null; // rebuild the mesh list in case the model changed
    },
  };
}