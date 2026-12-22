// Walk mode: capsule collision from ifc-lite's viewer (./walkcore, MPL-2.0).
import type { Renderer } from "@ifc-lite/renderer";
import { asBox } from "./ifc-utils";
import { createDescent, findLanding } from "./landing";
import {
  JUMP_SPEED,
  WALK_RADIUS,
  WALK_STAND_EYE,
  WALK_STAND_HEIGHT,
  WALK_TUCK_HEIGHT,
} from "./walkcore/walkCharacter";
import type { WalkCharacter } from "./walkcore/walkCharacter";
import { WalkCollisionWorld, type WalkGeometrySource, type WalkPiece } from "./walkcore/walkCollisionWorld";
import { prefetchAround } from "./walkcore/walkPrefetch";
import { NO_INPUT, RUN_SPEED, WalkSession, type Vec3 } from "./walkcore/walkSession";

const WALK_SPEED = 1.45; // m/s at normal speed
const STEP_HEIGHT = 0.3; // taller than this must be jumped
const MAX_RISE = 16; // m/s; caps very fast jump clicking (about 10 m up)
const AIR_CONTROL = 6; // steering in mid-air: higher = sharper
const FALL_LIMIT = 2.5; // falling this far with nothing below puts you back where you last stood
const THROUGH_REACH = 2; // how far ahead "Go through" looks for a barrier
const THROUGH_MAX = 3; // how far past its face it looks for a place to stand
const CLIMB = 1.2; // "Go through" may land on something this much higher (sofa, platform)
const KNEES_UP = 0.8; // how far the feet can be pulled up in mid-air to clear an edge
const DIVE_SPEED = 2.4; // m/s through a low gap in mid-air
const DIVE_TIME = 0.8; // seconds a dive can float

type MeshLike = WalkPiece & { expressId: number };
// Newer renderer methods are optional, so older versions still work.
export type SceneLike = {
  iterateMeshData: () => Iterable<MeshLike>;
  getEntityBoundingBox: (id: number) => unknown;
  getAllMeshDataExpressIds?: () => Iterable<number>;
  getMeshDataPieces?: (id: number) => readonly WalkPiece[] | undefined;
  isInstancedEntity?: (id: number) => boolean;
  getInstancedEntityBounds?: (id: number) => unknown;
  getInstancedMeshDataPieces?: (id: number) => readonly WalkPiece[] | undefined;
};

export function sceneSource(scene: SceneLike): WalkGeometrySource {
  let grouped: Map<number, WalkPiece[]> | null = null;
  const group = () => {
    if (!grouped) {
      grouped = new Map();
      for (const m of scene.iterateMeshData()) {
        const list = grouped.get(m.expressId);
        if (list) list.push(m);
        else grouped.set(m.expressId, [m]);
      }
    }
    return grouped;
  };
  const native = !!scene.getAllMeshDataExpressIds && !!scene.getMeshDataPieces;
  return {
    entityIds: () => (native ? scene.getAllMeshDataExpressIds!() : group().keys()),
    bounds: (id) => {
      const a = asBox(scene.getEntityBoundingBox(id));
      const b = scene.isInstancedEntity?.(id) ? asBox(scene.getInstancedEntityBounds?.(id)) : null;
      if (!a || !b) return a ?? b;
      return {
        min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y), z: Math.min(a.min.z, b.min.z) },
        max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y), z: Math.max(a.max.z, b.max.z) },
      };
    },
    pieces: (id) => {
      const flat = native ? scene.getMeshDataPieces!(id) : group().get(id);
      const inst = scene.isInstancedEntity?.(id) ? scene.getInstancedMeshDataPieces?.(id) : undefined;
      return flat && inst ? [...flat, ...inst] : (flat ?? inst);
    },
  };
}

export function createWalker(
  scene: ReturnType<Renderer["getScene"]>,
  camera: ReturnType<Renderer["getCamera"]>,
  ignored: () => Set<number>, // passed through completely (proxies, doors, voids, hidden...)
  host: HTMLElement,
  signal: AbortSignal,
  _floors: () => Set<number> = () => new Set(), // unused: the capsule steps over low edges itself
  notify: (msg: string) => void = () => {},
  _describe: (id: number) => string = (id) => `#${id}`, // unused
) {
  let world: WalkCollisionWorld | null = null;
  let session: WalkSession | null = null;
  let lastEye: Vec3 | null = null;
  let safe: Vec3 | null = null; // last place you stood
  let throughReq = false;
  let jumps = 0; // clicks not used yet
  let diveFor = 0; // seconds floated in this dive
  let descent: ReturnType<typeof createDescent> | null = null; // gliding down into Walk

  const goThrough = () => {
    throughReq = true;
  };
  const jump = () => {
    jumps++;
  };

  const makeButton = (cls: string, html: string, title: string, css: string, fn: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ifc-glass ${cls}`;
    b.innerHTML = html;
    b.title = title;
    b.style.cssText =
      "position:absolute;bottom:calc(var(--dock, 16px) + 110px);width:64px;height:64px;border-radius:50%;z-index:6;display:none;touch-action:none;" + css;
    b.onpointerdown = (e) => {
      e.preventDefault();
      fn();
    };
    host.appendChild(b);
    return b;
  };
  const jumpBtn = makeButton("ifc-jump", "Jump", "Jump (Space). Click again in the air to go higher", "right:12px", jump);
  const passBtn = makeButton("ifc-through", "Go<br>through", "Go through (G)", "right:88px;font-size:11px;line-height:1.15;padding:0", goThrough);

  window.addEventListener(
    "keydown",
    (e) => {
      if (jumpBtn.style.display === "none") return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.code === "Space") jump();
      else if (e.code === "KeyG") goThrough();
    },
    { signal },
  );
  signal.addEventListener("abort", () => {
    jumpBtn.remove();
    passBtn.remove();
  });

  // Crossings of surfaces between two points at one height. Odd means the far point is inside a solid.
  function crossings(w: WalkCollisionWorld, x: number, y: number, z: number, fx: number, fz: number, dist: number) {
    let n = 0;
    let t = 0;
    for (let i = 0; i < 40; i++) {
      const hit = w.raycast(x + fx * t, y, z + fz * t, fx, 0, fz, dist - t);
      if (!hit) break;
      if (hit.t > 0.001 || i === 0) n++;
      t += hit.t + 0.005;
      if (t >= dist) break;
    }
    return n;
  }

  // Inside a thick solid. Asks several directions, so one open surface (glass, a thin panel) can't fool it.
  function buried(w: WalkCollisionWorld, x: number, y: number, z: number) {
    const odd = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].filter(([dx, dz]) => crossings(w, x, y, z, dx, dz, 200) % 2 === 1);
    return odd.length >= 3;
  }

  // Heights to stand at above one point: floors and furniture tops, nearest to your level first.
  function landings(w: WalkCollisionWorld, x: number, feet: number, z: number, ground: number) {
    const levels: number[] = [];
    let from = feet + CLIMB;
    let below = false; // something further down to fall onto
    for (let i = 0; i < 12; i++) {
      const hit = w.raycast(x, from, z, 0, -1, 0, 200);
      if (!hit) {
        below = ground < feet - 0.6; // the invisible ground at the bottom of the model
        if (!below && Number.isFinite(ground)) levels.push(ground + 0.01);
        break;
      }
      const top = from - hit.t;
      if (Math.abs(hit.ny) > 0.7) {
        if (top < feet - 0.6) {
          below = true;
          break;
        }
        levels.push(top + 0.01);
      }
      from = top - 0.01;
    }
    levels.sort((a, b) => Math.abs(a - feet) - Math.abs(b - feet));
    // Lower ground: come out at your own height and drop onto it.
    if (below) levels.push(feet + 0.02);
    return levels;
  }

  // Move to the first spot beyond the barrier ahead where the body fits.
  function through(w: WalkCollisionWorld, s: WalkSession, fx: number, fz: number): string | null {
    const c = s.character;
    const { feetX, feetY, feetZ } = c;
    // Chest first, so a wall behind a sofa counts before the sofa.
    const first = [1, 1.5, 0.4]
      .map((h) => w.raycast(feetX, feetY + h, feetZ, fx, 0, fz, THROUGH_REACH))
      .find((hit) => hit);
    if (!first) return "Nothing ahead to go through";
    const start = first.t + WALK_RADIUS + 0.06;
    for (const height of [WALK_STAND_HEIGHT, WALK_TUCK_HEIGHT])
      for (let u = start; u <= start + THROUGH_MAX; u += 0.1)
        for (const side of [0, 0.35, -0.35, 0.7, -0.7]) {
          const x = feetX + fx * u - fz * side;
          const z = feetZ + fz * u + fx * side;
          for (const y of landings(w, x, feetY, z, c.groundY)) {
            if (c.overlaps(x, y, z, height) || buried(w, x, y + height / 2, z)) continue;
            const low = height === WALK_TUCK_HEIGHT;
            s.resume(x, y, z, low);
            if (low) c.height = WALK_TUCK_HEIGHT; // stands up by itself when there is room
            return null;
          }
        }
    return "No room on the other side";
  }

  // Parkour: when only a low gap is open ahead, tuck to fit it. In mid-air also pull the feet up
  // and dive. (dx, dz) is the direction you steer, or 0, 0.
  function squeeze(s: WalkSession, c: WalkCharacter, dx: number, dz: number, dt: number) {
    const wanted = () => {
      if (!dx && !dz) return -1;
      const y = c.feetY + 0.02;
      for (const u of [0.12, 0.3, 0.48]) {
        const x = c.feetX + dx * u;
        const z = c.feetZ + dz * u;
        if (!c.overlaps(x, y, z, WALK_STAND_HEIGHT)) continue;
        for (let lift = 0; lift <= (c.grounded ? 0 : KNEES_UP); lift += 0.1)
          if (
            !c.overlaps(x, y + lift, z, WALK_TUCK_HEIGHT) &&
            !c.overlaps(c.feetX, y + lift, c.feetZ, WALK_TUCK_HEIGHT)
          )
            return lift;
        return -1; // a real wall
      }
      return -1;
    };
    const lift = wanted();
    c.tucked = lift >= 0;
    if (c.grounded) diveFor = 0;
    if (!c.tucked || c.grounded || diveFor >= DIVE_TIME) return;
    diveFor += dt;
    if (lift > 0) s.liftFeet(lift);
    c.velX = dx * DIVE_SPEED;
    c.velZ = dz * DIVE_SPEED;
    c.velY = 0;
  }

  function update(mx: number, my: number, speedFactor: number, dt: number) {
    const p = camera.getPosition();
    const t = camera.getTarget();
    const look = { x: t.x - p.x, y: t.y - p.y, z: t.z - p.z };
    const eye = { x: p.x, y: p.y, z: p.z };

    if (!world || !session) {
      world = new WalkCollisionWorld(sceneSource(scene as unknown as SceneLike), {
        collidable: (id) => !ignored().has(id),
      });
      session = new WalkSession(world);
      session.character.stepHeight = STEP_HEIGHT;
      lastEye = null;
    }

    // First frame, or something else moved the camera (Home, a preset view): set the walker down again.
    if (!lastEye || Math.hypot(eye.x - lastEye.x, eye.y - lastEye.y, eye.z - lastEye.z) > 0.02) {
      const raw = Number(camera.getFOV());
      const fov = raw > 3.2 ? (raw * Math.PI) / 180 : raw > 0 ? raw : 0.8;
      const aspect = host.clientWidth / Math.max(1, host.clientHeight) || 1;
      const spot = findLanding(world, session.character, eye, look, fov, aspect);
      if (spot) session.resume(spot.x, spot.y, spot.z);
      else session.spawn(eye, look); // nowhere open in view: the old search, indoors included
      const { feetX, feetY, feetZ } = session.character;
      const away = Math.hypot(feetX - eye.x, feetY + WALK_STAND_EYE - eye.y, feetZ - eye.z);
      // Already standing there: nothing to glide.
      descent = away > 0.5 ? createDescent(eye, look, { x: feetX, y: feetY, z: feetZ }) : null;
      safe = null;
      jumps = 0;
    }

    const c = session.character;
    if (descent) {
      prefetchAround(world, c, 2); // get the landing spot ready on the way
      const g = descent.step(dt, look, mx !== 0 || my !== 0 || jumps > 0);
      jumps = 0;
      throughReq = false;
      if (g.done) descent = null;
      camera.setPosition(g.eye.x, g.eye.y, g.eye.z);
      camera.setTarget(g.eye.x + g.look.x, g.eye.y + g.look.y, g.eye.z + g.look.z);
      lastEye = g.eye;
      return;
    }
    if (throughReq) {
      throughReq = false;
      const flat = Math.hypot(look.x, look.z) || 1;
      const msg = through(world, session, look.x / flat, look.z / flat);
      if (msg) notify(msg);
      else safe = null; // a long drop on the other side is fine
    }

    // The session only has walk and run speeds, so scale the input against run speed.
    const k = Math.min(1, (WALK_SPEED * speedFactor) / RUN_SPEED);

    // Steering direction on the ground plane.
    const flat = Math.hypot(look.x, look.z) || 1;
    const wx = (look.x * my - look.z * mx) / flat;
    const wz = (look.z * my + look.x * mx) / flat;
    const push = Math.hypot(wx, wz);
    squeeze(session, c, push > 0.1 ? wx / push : 0, push > 0.1 ? wz / push : 0, dt);
    if (push > 0.1 && !c.grounded && !c.tucked) {
      const a = Math.min(1, AIR_CONTROL * dt);
      const v = (k * RUN_SPEED) / Math.max(1, push);
      c.velX += (wx * v - c.velX) * a;
      c.velZ += (wz * v - c.velZ) * a;
    }

    // Every click adds one full jump of height, on the ground or in the air.
    if (jumps > 0 && !c.grounded) diveFor = DIVE_TIME; // jumping again ends a dive
    for (; jumps > 0; jumps--) {
      const up = Math.max(c.velY, 0);
      c.velY = Math.min(MAX_RISE, Math.sqrt(up * up + JUMP_SPEED * JUMP_SPEED));
      c.grounded = false;
    }

    const next = session.frame(dt, { ...NO_INPUT, run: true, forward: my * k, right: mx * k }, look);
    prefetchAround(world, c, 2);

    if (c.grounded) {
      safe = { x: c.feetX, y: c.feetY, z: c.feetZ };
    } else if (
      safe &&
      c.velY < 0 &&
      safe.y - c.feetY > FALL_LIMIT &&
      !world.raycast(c.feetX, c.feetY + 0.5, c.feetZ, 0, -1, 0, 500)
    ) {
      // Off the edge of the model, with nothing to land on.
      session.resume(safe.x, safe.y, safe.z);
      next.x = safe.x;
      next.y = safe.y + WALK_STAND_EYE;
      next.z = safe.z;
    }

    camera.setPosition(next.x, next.y, next.z);
    camera.setTarget(next.x + look.x, next.y + look.y, next.z + look.z);
    lastEye = next;
  }

  return {
    update,
    goThrough,
    reset(mode: string) {
      const on = mode === "walk";
      jumpBtn.style.display = on ? "" : "none";
      passBtn.style.display = on ? "" : "none";
      world = null;
      session = null;
      lastEye = null;
      safe = null;
      throughReq = false;
      jumps = 0;
      diveFor = 0;
      descent = null;
    },
  };
}