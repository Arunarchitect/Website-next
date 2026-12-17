// Where Walk puts you down, and the glide that takes you there.
import { clamp } from "./ifc-utils";
import { WALK_STAND_EYE, WALK_STAND_HEIGHT } from "./walkcore/walkCharacter";
import type { WalkCharacter } from "./walkcore/walkCharacter";
import type { WalkCollisionWorld } from "./walkcore/walkCollisionWorld";
import type { Vec3 } from "./walkcore/walkSession";

// ---------- Tuning ----------
const COLS = 17; // sample rays across the view
const ROWS = 25; // sample rays down the view
const FLAT = 0.95; // 1 = level. Pitched roofs are steeper than this.
const PATCH = 0.6; // metres of level ground needed around your feet
const DROP_STRAIGHT = 4; // hovering this low: go straight down
const HIGH_COST = 4; // each metre above the lowest ground counts as this many metres further away
const SIDE_COST = 1; // how much the sides of the view count as further away
const GLIDE_SPEED = 14; // m/s; long ways down are faster, see MIN and MAX
const MIN_TIME = 0.7; // seconds
const MAX_TIME = 3.2;

// Level ground on every side, so you don't land on a wall top, a beam or a railing.
function level(w: WalkCollisionWorld, x: number, y: number, z: number): boolean {
  let ok = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const hit = w.raycast(x + Math.cos(a) * PATCH, y + 0.5, z + Math.sin(a) * PATCH, 0, -1, 0, 0.7);
    if (hit && Math.abs(hit.t - 0.5) < 0.15) ok++;
  }
  return ok >= 7;
}

// Feet position for someone looking from `eye` along `look`, or null if there is nowhere good.
export function findLanding(
  w: WalkCollisionWorld,
  c: WalkCharacter,
  eye: Vec3,
  look: Vec3,
  fov: number, // vertical, radians
  aspect: number,
): Vec3 | null {
  const fits = (p: Vec3) =>
    level(w, p.x, p.y, p.z) && !c.overlaps(p.x, p.y + 0.02, p.z, WALK_STAND_HEIGHT);

  // Already close above a floor (low flight, or inside a room).
  const under = w.raycast(eye.x, eye.y, eye.z, 0, -1, 0, DROP_STRAIGHT);
  if (under && under.ny > FLAT) {
    const p = { x: eye.x, y: eye.y - under.t + 0.01, z: eye.z };
    if (fits(p)) return p;
  }

  // Otherwise every level surface you can see is a candidate.
  const n = Math.hypot(look.x, look.y, look.z) || 1;
  const f = { x: look.x / n, y: look.y / n, z: look.z / n };
  const flat = Math.hypot(f.x, f.z);
  const r = flat > 1e-3 ? { x: -f.z / flat, z: f.x / flat } : { x: 1, z: 0 };
  const u = { x: -r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y };
  const tan = Math.tan(fov / 2);
  const seen: { p: Vec3; side: number }[] = [];
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      // Stay off the screen edge, so the spot is clearly in the picture.
      const sx = ((i + 0.5) / COLS) * 2 - 1;
      const sy = ((j + 0.5) / ROWS) * 2 - 1;
      const a = sx * 0.85 * tan * aspect;
      const b = sy * 0.85 * tan;
      const dx = f.x + r.x * a + u.x * b;
      const dy = f.y + u.y * b;
      const dz = f.z + r.z * a + u.z * b;
      if (dy >= 0) continue; // looking up: no ground there
      const l = Math.hypot(dx, dy, dz);
      const hit = w.raycast(eye.x, eye.y, eye.z, dx / l, dy / l, dz / l, 2000);
      if (!hit || hit.ny < FLAT) continue;
      const t = hit.t / l;
      seen.push({
        p: { x: eye.x + dx * t, y: eye.y + dy * t + 0.01, z: eye.z + dz * t },
        side: Math.abs(sx),
      });
    }
  if (!seen.length) return null;

  // Nearest first. Ground is preferred over roofs and terraces, the middle over the sides.
  const heights = seen.map((s) => s.p.y).sort((a, b) => a - b);
  const ground = heights[Math.floor(heights.length * 0.1)];
  const cost = ({ p, side }: (typeof seen)[number]) =>
    Math.hypot(p.x - eye.x, p.z - eye.z) * (1 + side * SIDE_COST) +
    Math.max(0, p.y - ground - 1) * HIGH_COST;
  return (
    seen
      .map((s) => ({ p: s.p, cost: cost(s) }))
      .sort((a, b) => a.cost - b.cost)
      .find((s) => fits(s.p))?.p ?? null
  );
}

// ---------- Glide ----------
const ease = (k: number) => k * k * (3 - 2 * k);

// Flies the eye from where it is to standing at `feet`: over the spot first, then down onto it.
export function createDescent(from: Vec3, look: Vec3, feet: Vec3) {
  const to = { x: feet.x, y: feet.y + WALK_STAND_EYE, z: feet.z };
  const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  const time = clamp(dist / GLIDE_SPEED, MIN_TIME, MAX_TIME);
  const dir = Math.hypot(look.x, look.y, look.z) || 1;
  const pitch = Math.asin(clamp(look.y / dir, -1, 1));
  const yaw = Math.atan2(look.x, look.z);
  let k = 0;
  let last: Vec3 | null = null;
  let free = false; // the user turned: stop steering the view

  return {
    // `now` is the camera's current view direction. Returns the new eye and view direction.
    step(dt: number, now: Vec3, hurry: boolean) {
      if (last) {
        const a = Math.hypot(now.x, now.y, now.z) || 1;
        const turned = Math.hypot(now.x / a - last.x, now.y / a - last.y, now.z / a - last.z);
        if (turned > 0.002) free = true;
      }
      k = Math.min(1, k + (dt / time) * (hurry ? 3 : 1));
      const across = ease(Math.min(1, k / 0.8));
      const down = ease(k);
      const eye = {
        x: from.x + (to.x - from.x) * across,
        y: from.y + (to.y - from.y) * down,
        z: from.z + (to.z - from.z) * across,
      };
      let view = now;
      if (!free) {
        // Keep the heading and level the view out towards the end.
        const p = pitch * (1 - ease(clamp((k - 0.35) / 0.65, 0, 1)));
        view = { x: Math.sin(yaw) * Math.cos(p), y: Math.sin(p), z: Math.cos(yaw) * Math.cos(p) };
        last = view;
      }
      return { eye, look: view, done: k >= 1 };
    },
  };
}
