// Walk mode: capsule collision from ifc-lite's viewer (./walkcore, MPL-2.0).
import type { Renderer } from "@ifc-lite/renderer";
import { asBox } from "./ifc-utils";
import { WALK_RADIUS, WALK_STAND_EYE, WALK_STAND_HEIGHT } from "./walkcore/walkCharacter";
import { WalkCollisionWorld, type WalkGeometrySource, type WalkPiece } from "./walkcore/walkCollisionWorld";
import { prefetchAround } from "./walkcore/walkPrefetch";
import { NO_INPUT, RUN_SPEED, WalkSession, type Vec3 } from "./walkcore/walkSession";

const WALK_SPEED = 1.45; // m/s at normal speed
const STEP_HEIGHT = 0.3; // taller than this must be jumped
const FALL_LIMIT = 2.5; // a longer drop puts you back where you last stood
const THROUGH_REACH = 1.6; // how far ahead "Go through" looks
const THROUGH_MAX = 1.5; // thickest barrier it passes

type MeshLike = WalkPiece & { expressId: number };
// Newer renderer methods are optional, so older versions still work.
type SceneLike = {
  iterateMeshData: () => Iterable<MeshLike>;
  getEntityBoundingBox: (id: number) => unknown;
  getAllMeshDataExpressIds?: () => Iterable<number>;
  getMeshDataPieces?: (id: number) => readonly WalkPiece[] | undefined;
  isInstancedEntity?: (id: number) => boolean;
  getInstancedEntityBounds?: (id: number) => unknown;
  getInstancedMeshDataPieces?: (id: number) => readonly WalkPiece[] | undefined;
};

function sceneSource(scene: SceneLike): WalkGeometrySource {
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
  let airTop = -Infinity;
  let throughReq = false;

  const goThrough = () => {
    throughReq = true;
  };
  const jump = () => session?.queueJump();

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
  const jumpBtn = makeButton("ifc-jump", "Jump", "Jump (Space)", "right:12px", jump);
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

  // Move to the first spot beyond the barrier ahead where the body fits.
  function through(w: WalkCollisionWorld, s: WalkSession, fx: number, fz: number): string | null {
    const c = s.character;
    const y = c.feetY + 1;
    const first = w.raycast(c.feetX, y, c.feetZ, fx, 0, fz, THROUGH_REACH);
    if (!first) return "Nothing ahead to go through";
    for (let u = first.t + WALK_RADIUS + 0.06; u <= first.t + THROUGH_MAX + WALK_RADIUS; u += 0.1) {
      const x = c.feetX + fx * u;
      const z = c.feetZ + fz * u;
      const down = w.raycast(x, c.feetY + 0.5, z, 0, -1, 0, 1.1);
      if (!down) continue;
      const floor = c.feetY + 0.5 - down.t + 0.01;
      if (c.overlaps(x, floor, z, WALK_STAND_HEIGHT)) continue;
      if (crossings(w, c.feetX, y, c.feetZ, fx, fz, u) % 2 === 1) continue;
      s.resume(x, floor, z);
      return null;
    }
    return "No room on the other side";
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
      session.spawn(eye, look);
      look.y = 0;
      safe = null;
      airTop = -Infinity;
    }

    const c = session.character;
    if (throughReq) {
      throughReq = false;
      const flat = Math.hypot(look.x, look.z) || 1;
      const msg = c.grounded ? through(world, session, look.x / flat, look.z / flat) : "Land first, then go through";
      if (msg) notify(msg);
    }

    // The session only has walk and run speeds, so scale the input against run speed.
    const k = Math.min(1, (WALK_SPEED * speedFactor) / RUN_SPEED);
    const next = session.frame(dt, { ...NO_INPUT, run: true, forward: my * k, right: mx * k }, look);
    prefetchAround(world, c, 2);

    if (c.grounded) {
      safe = { x: c.feetX, y: c.feetY, z: c.feetZ };
      airTop = -Infinity;
    } else {
      airTop = Math.max(airTop, c.feetY);
      if (safe && airTop - c.feetY > FALL_LIMIT) {
        session.resume(safe.x, safe.y, safe.z);
        next.x = safe.x;
        next.y = safe.y + WALK_STAND_EYE;
        next.z = safe.z;
        airTop = -Infinity;
      }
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
    },
  };
}