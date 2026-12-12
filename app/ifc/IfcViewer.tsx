"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { IfcParser, extractPropertiesOnDemand } from "@ifc-lite/parser";
import { GeometryProcessor } from "@ifc-lite/geometry";
import { Renderer } from "@ifc-lite/renderer";

type V3 = { x: number; y: number; z: number };
type Box = { min: V3; max: V3 };
type Mode = "orbit" | "pan" | "walk" | "fly";
type LayerKey = "openings" | "spaces";
type Panel = null | "views" | "layers" | "help" | "info";

const VIEWS = [
  { id: "iso", label: "Isometric" },
  { id: "front", label: "Front" },
  { id: "back", label: "Back" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
  { id: "top", label: "Top" },
  { id: "bottom", label: "Bottom" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

// Camera offset direction per view (Y-up: +Z front, +X right, +Y top).
const VIEW_DIR: Record<ViewId, V3> = {
  iso: { x: 1, y: 0.8, z: 1 },
  front: { x: 0, y: 0, z: 1 },
  back: { x: 0, y: 0, z: -1 },
  right: { x: 1, y: 0, z: 0 },
  left: { x: -1, y: 0, z: 0 },
  top: { x: 0, y: 1, z: 0.02 },
  bottom: { x: 0, y: -1, z: 0.02 },
};

const MODE_HELP: Record<Mode, string> = {
  orbit: "Drag to rotate · Pinch to zoom · Two fingers to move",
  pan: "Drag to move the view · Pinch to zoom",
  walk: "Stick to walk · Drag to look around",
  fly: "Stick to fly · Drag to look · ▲▼ up and down",
};

// IFC types treated as "voids" and "spaces" (both spellings, in case the index keeps original case).
const OPENING_TYPES = ["IFCOPENINGELEMENT", "IfcOpeningElement", "IFCOPENINGSTANDARDCASE", "IfcOpeningStandardCase"];
const SPACE_TYPES = ["IFCSPACE", "IfcSpace"];

type Selection = {
  id: number;
  name: string;
  globalId: string;
  psets: ReturnType<typeof extractPropertiesOnDemand>;
};

type Api = {
  home(): void;
  view(v: ViewId): void;
  focus(): void;
  hide(): void;
  isolate(): void;
  showAll(): void;
  clear(): void;
  setLayer(k: LayerKey, show: boolean): void;
  zoomRate(rate: number): void; // >0 zoom in, <0 zoom out, 0 stop
  setMove(x: number, y: number): void; // x = strafe right, y = forward
  setVertical(v: number): void; // 1 up, -1 down, 0 stop
  modeChanged(m: Mode): void;
};

// ---- Tuning ----
const PINCH_GAIN = 700;
const ZOOM_K = 0.0014;
const ZOOM_LEVER_MAX = 25;
const ZOOM_BUTTON_RATE = 10;
const MOVE_MS = 350;
const LOOK_SENS = 0.005;
const MOVE_SPEED = 0.3; // model radii per second at normal speed
const SPEEDS = [0.3, 1, 3] as const;
const SPEED_LABELS = ["Slow", "Normal", "Fast"] as const;
const DOUBLE_TAP_MS = 350;
const DEBUG = true;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const isV3 = (v: unknown): v is V3 => {
  const c = v as V3 | null;
  return !!c && typeof c.x === "number" && typeof c.y === "number" && typeof c.z === "number";
};
const toV3 = (v: unknown): V3 | null => (isV3(v) ? { x: v.x, y: v.y, z: v.z } : null);
const asBox = (b: unknown): Box | null => {
  const c = b as Box | null;
  return c && isV3(c.min) && isV3(c.max) ? c : null;
};
const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const mul = (a: V3, k: number): V3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
const norm = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : { x: 0, y: 0, z: 0 };
};
const cross = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const centerOf = (b: Box): V3 => mul(add(b.min, b.max), 0.5);
const lerp = (a: V3, b: V3, t: number): V3 => add(a, mul(sub(b, a), t));

// Express IDs of every entity whose type is in `types`, from the parser's type index.
function idsOfTypes(store: unknown, types: string[]): number[] {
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

// ---- On-screen joystick: x (right) and y (forward) in -1..1 ----
function Joystick({ onMove, lifted }: { onMove: (x: number, y: number) => void; lifted: boolean }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const idRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const update = (e: RPointerEvent<HTMLDivElement>) => {
    const r = baseRef.current!.getBoundingClientRect();
    const R = r.width / 2;
    let dx = e.clientX - (r.left + R);
    let dy = e.clientY - (r.top + R);
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    setKnob({ x: dx, y: dy });
    const nx = dx / R;
    const ny = dy / R;
    const dead = Math.hypot(nx, ny) < 0.12;
    onMove(dead ? 0 : nx, dead ? 0 : -ny); // stick up = forward
  };
  const release = () => {
    idRef.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={baseRef}
      className={`ifc-joy ${lifted ? "lift" : ""}`}
      aria-label="Move"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        idRef.current = e.pointerId;
        update(e);
      }}
      onPointerMove={(e) => {
        if (idRef.current === e.pointerId) update(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div className="ifc-joy-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

export default function IfcViewer({ file }: { file: File }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<Api | null>(null);
  const modeRef = useRef<Mode>("orbit");
  const speedRef = useRef(1);

  const [mode, setModeState] = useState<Mode>("orbit");
  const [speedIdx, setSpeedIdx] = useState(1);
  const [panel, setPanel] = useState<Panel>(null);
  const [progress, setProgress] = useState<{ label: string; pct: number } | null>({
    label: "Starting viewer…",
    pct: 2,
  });
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [hint, setHint] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [lever, setLever] = useState(0);
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({ openings: false, spaces: true });
  const [counts, setCounts] = useState<Record<LayerKey, number>>({ openings: 0, spaces: 0 });
  const [hiddenInfo, setHiddenInfo] = useState({ hidden: 0, isolated: false });

  const changeMode = (m: Mode) => {
    modeRef.current = m;
    setModeState(m);
    apiRef.current?.modeChanged(m);
  };
  const cycleSpeed = () => {
    const next = (speedRef.current + 1) % SPEEDS.length;
    speedRef.current = next;
    setSpeedIdx(next);
  };
  const toggleLayer = (k: LayerKey) => {
    const v = !layers[k];
    setLayers({ ...layers, [k]: v });
    apiRef.current?.setLayer(k, v);
  };
  const togglePanel = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
    host.appendChild(canvas);

    const abort = new AbortController();
    const { signal } = abort;
    let frame = 0;
    let observer: ResizeObserver | undefined;
    let creep: ReturnType<typeof setInterval> | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    const t0 = performance.now();
    const clock = setInterval(() => setElapsed(Math.floor((performance.now() - t0) / 1000)), 1000);
    let pct = 0;

    const set = (label: string, p: number) => {
      if (signal.aborted) return;
      pct = Math.max(pct, p);
      setProgress({ label, pct });
    };
    const say = (msg: string) => {
      setToast(msg);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => setToast(""), 3200);
    };

    async function start() {
      if (!("gpu" in navigator)) {
        setProgress(null);
        setError("This browser does not support WebGPU. Try a recent Chrome or Edge, over HTTPS.");
        return;
      }

      const resize = () => {
        canvas.width = Math.max(1, canvas.clientWidth);
        canvas.height = Math.max(1, canvas.clientHeight);
      };
      resize();

      set("Starting viewer…", 4);
      await wait(30);
      const renderer = new Renderer(canvas);
      const geometry = new GeometryProcessor();
      await Promise.all([renderer.init(), geometry.init()]);

      set("Reading file…", 8);
      await wait(30);
      const buffer = await file.arrayBuffer();

      set("Reading model data…", 10);
      await wait(30);
      const store = await new IfcParser().parseColumnar(buffer, {
        onProgress: ({ percent }) => set("Reading model data…", 10 + percent * 0.35),
      });
      if (signal.aborted) return;

      set("Building 3D geometry…", 45);
      creep = setInterval(() => set("Building 3D geometry…", pct + (95 - pct) * 0.04), 250);
      await wait(30);
      const result = await geometry.process(new Uint8Array(buffer));
      clearInterval(creep);
      if (signal.aborted) return;

      set("Preparing view…", 97);
      await wait(30);
      renderer.loadGeometry(result);
      renderer.fitToView();
      observer = new ResizeObserver(resize);
      observer.observe(canvas);

      const camera = renderer.getCamera();
      const scene = renderer.getScene();

      const selectedIds = new Set<number>();
      const hiddenIds = new Set<number>(); // what the renderer hides = user-hidden + switched-off layers
      const userHidden = new Set<number>();
      let isolatedIds: Set<number> | null = null;
      let currentId: number | null = null;
      let currentBox: Box | null = null;
      let zoomRate = 0;

      // ---- Layers (voids hidden by default) ----
      const layerIds: Record<LayerKey, Set<number>> = {
        openings: new Set(idsOfTypes(store, OPENING_TYPES)),
        spaces: new Set(idsOfTypes(store, SPACE_TYPES)),
      };
      const layerShow: Record<LayerKey, boolean> = { openings: false, spaces: true };
      if (DEBUG) {
        console.log("layer ids:", { openings: layerIds.openings.size, spaces: layerIds.spaces.size });
        try {
          const bt = (store as { entityIndex?: { byType?: Map<string, unknown> } }).entityIndex?.byType;
          console.log("entity type keys:", bt ? [...bt.keys()].slice(0, 25) : "no byType map");
        } catch {
          /* ignore */
        }
      }
      const rebuildHidden = () => {
        hiddenIds.clear();
        userHidden.forEach((id) => hiddenIds.add(id));
        (Object.keys(layerIds) as LayerKey[]).forEach((k) => {
          if (!layerShow[k]) layerIds[k].forEach((id) => hiddenIds.add(id));
        });
        setHiddenInfo({ hidden: userHidden.size, isolated: isolatedIds !== null });
      };
      rebuildHidden(); // applied before the first frame
      setCounts({ openings: layerIds.openings.size, spaces: layerIds.spaces.size });
      if (layerIds.openings.size > 0) {
        say(`${layerIds.openings.size} openings (voids) hidden. Layers menu to show them.`);
      }

      // Walk/Fly input
      let moveX = 0;
      let moveY = 0;
      let moveV = 0;
      const keys = new Set<string>();

      const modelBox = () => asBox(scene.getBounds());
      const b0 = modelBox();
      const radius = b0 ? Math.max(len(sub(b0.max, b0.min)) / 2, 1) : 10;

      // ---- Direct camera pose helpers ----
      const snap = () => ({ p: toV3(camera.getPosition()), t: toV3(camera.getTarget()) });
      const changed = (a: { p: V3 | null; t: V3 | null }, b: { p: V3 | null; t: V3 | null }) =>
        !!a.p && !!a.t && !!b.p && !!b.t && (len(sub(a.p, b.p)) > 1e-9 || len(sub(a.t, b.t)) > 1e-9);
      const applyPose = (p: V3, t: V3) => {
        camera.setPosition(p.x, p.y, p.z);
        camera.setTarget(t.x, t.y, t.z);
      };

      // ---- Pan: library first, own fallback if it moves nothing ----
      let libPan: "unknown" | "ok" | "bad" = "unknown";
      let panStrikes = 0;
      const ownPan = (dx: number, dy: number) => {
        const s = snap();
        if (!s.p || !s.t) return;
        const up0 = toV3(camera.getUp()) ?? { x: 0, y: 1, z: 0 };
        const fwd = norm(sub(s.t, s.p));
        const right = norm(cross(fwd, up0));
        const up = cross(right, fwd);
        const d = Math.max(len(sub(s.p, s.t)), 0.01);
        const raw = Number(camera.getFOV());
        const fov = raw > 3.2 ? (raw * Math.PI) / 180 : raw > 0 ? raw : 0.8;
        const k = (2 * d * Math.tan(fov / 2)) / Math.max(1, canvas.clientHeight);
        const m = add(mul(right, -dx * k), mul(up, dy * k));
        applyPose(add(s.p, m), add(s.t, m));
      };
      const panBy = (dx: number, dy: number) => {
        if (dx === 0 && dy === 0) return;
        if (libPan === "ok") return camera.pan(dx, dy);
        if (libPan === "unknown") {
          const before = snap();
          camera.pan(dx, dy);
          if (changed(before, snap())) {
            libPan = "ok";
            if (DEBUG) console.log("pan: library works");
            return;
          }
          if (++panStrikes >= 3) {
            libPan = "bad";
            console.warn("pan: library pan changed nothing, using fallback");
          }
        }
        ownPan(dx, dy);
      };

      // ---- Zoom: same approach ----
      let libZoom: "unknown" | "ok" | "bad" = "unknown";
      let zoomStrikes = 0;
      const ownZoom = (delta: number) => {
        const s = snap();
        if (!s.p || !s.t) return;
        const off = sub(s.p, s.t);
        const d = len(off);
        if (d < 1e-9) return;
        const nd = Math.max(0.05, d * Math.exp(delta * ZOOM_K));
        applyPose(add(s.t, mul(off, nd / d)), s.t);
      };
      const zoomBy = (delta: number, cx: number, cy: number) => {
        if (delta === 0) return;
        const r = canvas.getBoundingClientRect();
        if (libZoom === "ok") return camera.zoom(delta, false, cx, cy, r.width, r.height);
        if (libZoom === "unknown") {
          const before = snap();
          camera.zoom(delta, false, cx, cy, r.width, r.height);
          if (changed(before, snap())) {
            libZoom = "ok";
            if (DEBUG) console.log("zoom: library works");
            return;
          }
          if (++zoomStrikes >= 3) {
            libZoom = "bad";
            console.warn("zoom: library zoom changed nothing, using fallback");
          }
        }
        ownZoom(delta);
      };

      // ---- Walk / Fly ----
      const look = (dx: number, dy: number) => {
        const s = snap();
        if (!s.p || !s.t) return;
        const d = sub(s.t, s.p);
        const dist = Math.max(len(d), 0.5);
        const f = norm(d);
        let yaw = Math.atan2(f.x, f.z);
        let pitch = Math.asin(clamp(f.y, -1, 1));
        yaw -= dx * LOOK_SENS; // drag right = look right
        pitch = clamp(pitch - dy * LOOK_SENS, -1.45, 1.45);
        const nf: V3 = {
          x: Math.sin(yaw) * Math.cos(pitch),
          y: Math.sin(pitch),
          z: Math.cos(yaw) * Math.cos(pitch),
        };
        applyPose(s.p, add(s.p, mul(nf, dist)));
      };
      const move = (mx: number, my: number, mv: number, dt: number) => {
        const s = snap();
        if (!s.p || !s.t) return;
        const up0: V3 = { x: 0, y: 1, z: 0 };
        const viewDir = norm(sub(s.t, s.p));
        const right = norm(cross(viewDir, up0));
        const fwd = modeRef.current === "walk" ? norm({ x: viewDir.x, y: 0, z: viewDir.z }) : viewDir;
        const speed = radius * MOVE_SPEED * SPEEDS[speedRef.current];
        const m = add(add(mul(fwd, my * speed * dt), mul(right, mx * speed * dt)), mul(up0, mv * speed * dt));
        applyPose(add(s.p, m), add(s.t, m));
      };

      // ---- Camera glide for Home / Views / Focus ----
      type Anim = { t0: number; dur: number; fp: V3; ft: V3; tp: V3; tt: V3 };
      let anim: Anim | null = null;
      const moveTo = (tp: V3, tt: V3) => {
        const s = snap();
        if (!s.p || !s.t) return applyPose(tp, tt);
        anim = { t0: performance.now(), dur: MOVE_MS, fp: s.p, ft: s.t, tp, tt };
      };
      const frameBox = (box: Box, dir: V3, pad = 2.4) => {
        const c = centerOf(box);
        const rad = Math.max(len(sub(box.max, box.min)) / 2, 0.05);
        moveTo(add(c, mul(norm(dir), rad * pad)), c);
      };
      const currentDir = (): V3 => {
        const s = snap();
        const d = s.p && s.t ? sub(s.p, s.t) : VIEW_DIR.iso;
        return len(d) > 1e-6 ? d : VIEW_DIR.iso;
      };
      const safe = (name: string, fn: () => void) => {
        try {
          fn();
        } catch (e) {
          console.error(name, e);
          say(`${name} failed: ${String(e)}`);
        }
      };

      let last = performance.now();
      const draw = () => {
        const now = performance.now();
        const dtSec = Math.min(0.1, (now - last) / 1000);
        const dt60 = dtSec * 60;
        last = now;

        if (anim) {
          const k = Math.min(1, (now - anim.t0) / anim.dur);
          const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          applyPose(lerp(anim.fp, anim.tp, e), lerp(anim.ft, anim.tt, e));
          if (k >= 1) anim = null;
        }
        if (zoomRate !== 0) zoomBy(-zoomRate * dt60, canvas.clientWidth / 2, canvas.clientHeight / 2);
        if (modeRef.current === "walk" || modeRef.current === "fly") {
          const kx = (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0);
          const ky = (keys.has("w") ? 1 : 0) - (keys.has("s") ? 1 : 0);
          const kv = (keys.has(" ") || keys.has("e") ? 1 : 0) - (keys.has("q") || keys.has("c") ? 1 : 0);
          const mx = clamp(moveX + kx, -1, 1);
          const my = clamp(moveY + ky, -1, 1);
          const mv = modeRef.current === "fly" ? clamp(moveV + kv, -1, 1) : 0;
          if (mx !== 0 || my !== 0 || mv !== 0) {
            anim = null;
            move(mx, my, mv, dtSec);
          }
        }
        renderer.render({ selectedIds, hiddenIds, isolatedIds });
        frame = requestAnimationFrame(draw);
      };
      draw();
      setProgress(null);
      clearInterval(clock);
      setHint(true);
      hintTimer = setTimeout(() => setHint(false), 8000);

      const clearSelection = () => {
        selectedIds.clear();
        currentId = null;
        currentBox = null;
        camera.setOrbitCenter(null);
        setSelection(null);
        setPanel((p) => (p === "info" ? null : p));
      };

      apiRef.current = {
        home: () =>
          safe("Home", () => {
            const box = modelBox();
            if (!box) return say("Model bounds unavailable");
            camera.setOrbitCenter(null);
            frameBox(box, VIEW_DIR.iso);
          }),
        view: (v) =>
          safe(`View ${v}`, () => {
            const box = modelBox();
            if (!box) return say("Model bounds unavailable");
            camera.setOrbitCenter(null);
            frameBox(box, VIEW_DIR[v]);
          }),
        focus: () =>
          safe("Focus", () => {
            if (currentId === null) return say("Tap an object first");
            const box = currentBox ?? asBox(scene.getEntityBoundingBox(currentId));
            if (!box) return say("No bounding box for this object");
            camera.setOrbitCenter(centerOf(box));
            frameBox(box, currentDir(), 2.2);
          }),
        hide: () => {
          if (currentId === null) return say("Tap an object first");
          userHidden.add(currentId);
          rebuildHidden();
          clearSelection();
        },
        isolate: () => {
          if (currentId === null) return say("Tap an object first");
          isolatedIds = new Set([currentId]);
          rebuildHidden();
        },
        showAll: () => {
          userHidden.clear();
          isolatedIds = null;
          rebuildHidden();
        },
        clear: clearSelection,
        setLayer: (k, show) => {
          layerShow[k] = show;
          rebuildHidden();
        },
        zoomRate: (r) => {
          zoomRate = r;
          if (r !== 0) anim = null;
        },
        setMove: (x, y) => {
          moveX = x;
          moveY = y;
        },
        setVertical: (v) => {
          moveV = v;
        },
        modeChanged: (m) => {
          anim = null;
          moveX = 0;
          moveY = 0;
          moveV = 0;
          zoomRate = 0;
          if (m === "walk" || m === "fly") camera.setOrbitCenter(null);
        },
      };

      // ---- Keyboard (desktop) ----
      const typing = (t: EventTarget | null) => {
        const el = t as HTMLElement | null;
        return !!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
      };
      window.addEventListener("keydown", (e) => {
        if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.toLowerCase();
        const m = modeRef.current;
        if ((m === "walk" || m === "fly") && ["w", "a", "s", "d", " ", "e", "q", "c"].includes(k)) {
          if (k === " ") e.preventDefault();
          keys.add(k);
          return;
        }
        if (k === "escape") clearSelection();
        else if (k === "0" || k === "home") apiRef.current?.home();
        else if (k === "f") apiRef.current?.focus();
        else if (k === "h") apiRef.current?.hide();
        else if (k === "i") apiRef.current?.isolate();
      }, { signal });
      window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()), { signal });
      window.addEventListener("blur", () => keys.clear(), { signal });

      // ---- Pointer handling ----
      // 1 pointer: orbit / pan / look depending on mode. 2 pointers: pinch zoom + pan.
      const pointers = new Map<number, { x: number; y: number }>();
      let wantPan = false;
      let moved = 0;
      let lastDist = 0;
      let lastCenter = { x: 0, y: 0 };
      let lastTapT = 0;
      let lastTapId = -1; // -1 = last tap was on empty space

      const twoFinger = () => {
        const [a, b] = [...pointers.values()];
        return {
          dist: Math.hypot(a.x - b.x, a.y - b.y),
          center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        };
      };

      canvas.addEventListener("pointerdown", (e) => {
        anim = null;
        setHint(false);
        setPanel((p) => (p === "info" ? p : null));
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) {
          wantPan = e.button !== 0 || e.shiftKey || modeRef.current === "pan";
          moved = 0;
        } else if (pointers.size === 2) {
          moved += 100; // cancels tap-to-select
          const t = twoFinger();
          lastDist = t.dist;
          lastCenter = t.center;
        }
      }, { signal });

      canvas.addEventListener("pointermove", (e) => {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;

        if (pointers.size === 1) {
          moved += Math.abs(dx) + Math.abs(dy);
          if (wantPan) panBy(dx, dy);
          else if (modeRef.current === "orbit") camera.orbit(dx, dy);
          else look(dx, dy);
        } else if (pointers.size === 2) {
          const t = twoFinger();
          const r = canvas.getBoundingClientRect();
          if (lastDist > 0 && t.dist > 0) {
            zoomBy(Math.log(lastDist / t.dist) * PINCH_GAIN, t.center.x - r.left, t.center.y - r.top);
          }
          panBy(t.center.x - lastCenter.x, t.center.y - lastCenter.y);
          lastDist = t.dist;
          lastCenter = t.center;
        }
      }, { signal });

      const endPointer = (e: PointerEvent) => {
        pointers.delete(e.pointerId);
        if (pointers.size === 1) wantPan = modeRef.current === "pan";
      };
      canvas.addEventListener("pointerup", endPointer, { signal });
      canvas.addEventListener("pointercancel", endPointer, { signal });

      canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        anim = null;
        const r = canvas.getBoundingClientRect();
        zoomBy(e.deltaY, e.clientX - r.left, e.clientY - r.top);
      }, { signal, passive: false });
      canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });

      canvas.addEventListener("click", async (e) => {
        if (moved > 6) return; // was a drag or pinch
        const tapT = performance.now();
        const isDouble = tapT - lastTapT < DOUBLE_TAP_MS;
        lastTapT = tapT;

        const r = canvas.getBoundingClientRect();
        const hit = await renderer.pick(e.clientX - r.left, e.clientY - r.top);
        if (signal.aborted) return;

        if (!hit) {
          // double-tap empty space = home view
          if (isDouble && lastTapId === -1) apiRef.current?.home();
          lastTapId = -1;
          return clearSelection();
        }

        const again = isDouble && lastTapId === hit.expressId;
        lastTapId = hit.expressId;

        selectedIds.clear();
        selectedIds.add(hit.expressId);
        currentId = hit.expressId;
        currentBox = asBox(scene.getEntityBoundingBox(hit.expressId));
        if (modeRef.current === "orbit" || modeRef.current === "pan") {
          camera.setOrbitCenter(currentBox ? centerOf(currentBox) : null);
        }

        setSelection({
          id: hit.expressId,
          name: store.entities.getName(hit.expressId) || `#${hit.expressId}`,
          globalId: store.entities.getGlobalId(hit.expressId),
          psets: extractPropertiesOnDemand(store, hit.expressId),
        });

        // double-tap an object = zoom to it
        if (again) apiRef.current?.focus();
      }, { signal });
    }

    start().catch((err) => {
      console.error(err);
      clearInterval(creep);
      if (!signal.aborted) {
        setProgress(null);
        setError("Could not load this model. See the browser console for details.");
      }
    });

    return () => {
      abort.abort();
      apiRef.current = null;
      cancelAnimationFrame(frame);
      clearInterval(creep);
      clearInterval(clock);
      clearTimeout(toastTimer);
      clearTimeout(hintTimer);
      observer?.disconnect();
      canvas.remove();
    };
  }, [file]);

  const ready = !progress && !error;

  // Zoom lever: up = zoom in. If inverted in your browser, use -Math.sign(v).
  const onLever = (v: number) => {
    setLever(v);
    apiRef.current?.zoomRate(Math.sign(v) * Math.pow(Math.abs(v) / 100, 2) * ZOOM_LEVER_MAX);
  };
  const releaseLever = () => {
    setLever(0);
    apiRef.current?.zoomRate(0);
  };
  const holdZoom = (dir: 1 | -1) => apiRef.current?.zoomRate(dir * ZOOM_BUTTON_RATE);
  const stopZoom = () => apiRef.current?.zoomRate(0);
  const holdVertical = (v: number) => apiRef.current?.setVertical(v);

  const walkingish = mode === "walk" || mode === "fly";
  const hasHidden = hiddenInfo.hidden > 0 || hiddenInfo.isolated;

  return (
    <div className="ifc-canvas-wrap">
      <div ref={hostRef} className="ifc-canvas-host" />

      {ready && (
        <>
          {/* Mode switcher + caption */}
          <div className="ifc-modes ifc-glass" role="group" aria-label="Navigation mode">
            {(["orbit", "pan", "walk", "fly"] as const).map((m) => (
              <button
                key={m}
                className={`ifc-mode ${mode === m ? "on" : ""}`}
                aria-pressed={mode === m}
                onClick={() => changeMode(m)}
              >
                {m === "orbit" ? "Orbit" : m === "pan" ? "Pan" : m === "walk" ? "Walk" : "Fly"}
              </button>
            ))}
          </div>
          <div className="ifc-caption">
            <span>{MODE_HELP[mode]}</span>
            <button className="ifc-help-btn" aria-label="Help" onClick={() => togglePanel("help")}>?</button>
          </div>
          {walkingish && (
            <button className="ifc-chip ifc-speed" onClick={cycleSpeed}>
              Speed: {SPEED_LABELS[speedIdx]}
            </button>
          )}
          {hasHidden && (
            <button className="ifc-chip" onClick={() => apiRef.current?.showAll()}>
              {hiddenInfo.isolated ? "Isolated" : `${hiddenInfo.hidden} hidden`} · Show all
            </button>
          )}

          {/* Top-right menus */}
          <div className="ifc-menus">
            <button className={`ifc-round ifc-glass ${panel === "views" ? "on" : ""}`} onClick={() => togglePanel("views")} aria-label="Views">
              <span className="g">◫</span>
              <span className="t">Views</span>
            </button>
            <button className={`ifc-round ifc-glass ${panel === "layers" ? "on" : ""}`} onClick={() => togglePanel("layers")} aria-label="Layers">
              <span className="g">☰</span>
              <span className="t">Layers</span>
            </button>
          </div>

          {/* Zoom column with Home */}
          <div className="ifc-zoom ifc-glass" aria-label="Zoom">
            <button className="ifc-zbtn" aria-label="Home view" onClick={() => apiRef.current?.home()}>⌂</button>
            <button
              className="ifc-zbtn"
              aria-label="Zoom in"
              onPointerDown={() => holdZoom(1)}
              onPointerUp={stopZoom}
              onPointerLeave={stopZoom}
              onPointerCancel={stopZoom}
            >＋</button>
            <input
              type="range"
              min={-100}
              max={100}
              step={1}
              value={lever}
              aria-label="Zoom lever"
              onChange={(e) => onLever(Number(e.target.value))}
              onPointerUp={releaseLever}
              onPointerCancel={releaseLever}
              onBlur={releaseLever}
            />
            <button
              className="ifc-zbtn"
              aria-label="Zoom out"
              onPointerDown={() => holdZoom(-1)}
              onPointerUp={stopZoom}
              onPointerLeave={stopZoom}
              onPointerCancel={stopZoom}
            >－</button>
          </div>

          {/* Walk / Fly controls */}
          {walkingish && <Joystick lifted={!!selection} onMove={(x, y) => apiRef.current?.setMove(x, y)} />}
          {mode === "fly" && (
            <div className={`ifc-vert ${selection ? "lift" : ""}`}>
              <button
                className="ifc-vbtn ifc-glass"
                aria-label="Rise"
                onPointerDown={() => holdVertical(1)}
                onPointerUp={() => holdVertical(0)}
                onPointerLeave={() => holdVertical(0)}
                onPointerCancel={() => holdVertical(0)}
              >▲</button>
              <button
                className="ifc-vbtn ifc-glass"
                aria-label="Sink"
                onPointerDown={() => holdVertical(-1)}
                onPointerUp={() => holdVertical(0)}
                onPointerLeave={() => holdVertical(0)}
                onPointerCancel={() => holdVertical(0)}
              >▼</button>
            </div>
          )}

          {/* First-use hint */}
          {hint && !selection && (
            <div className="ifc-hint ifc-glass">Drag to rotate · Pinch to zoom · Double-tap an object to zoom to it</div>
          )}

          {/* Selection bar */}
          {selection && (
            <div className="ifc-selbar ifc-glass">
              <div className="ifc-selname">{selection.name}</div>
              <div className="ifc-selactions">
                <button className="ifc-act" onClick={() => apiRef.current?.focus()}>Focus</button>
                <button className="ifc-act" onClick={() => apiRef.current?.isolate()}>Isolate</button>
                <button className="ifc-act" onClick={() => apiRef.current?.hide()}>Hide</button>
                <button className={`ifc-act ${panel === "info" ? "on" : ""}`} onClick={() => togglePanel("info")}>Info</button>
                <button className="ifc-act ifc-x" aria-label="Deselect" onClick={() => apiRef.current?.clear()}>✕</button>
              </div>
            </div>
          )}

          {/* Popovers */}
          {(panel === "views" || panel === "layers" || panel === "help") && (
            <div className="ifc-backdrop" onPointerDown={() => setPanel(null)} />
          )}

          {panel === "views" && (
            <div className="ifc-pop ifc-glass">
              <div className="ifc-pop-title">View from</div>
              <div className="ifc-grid">
                {VIEWS.map((v) => (
                  <button
                    key={v.id}
                    className="ifc-act"
                    onClick={() => {
                      apiRef.current?.view(v.id);
                      setPanel(null);
                    }}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {panel === "layers" && (
            <div className="ifc-pop ifc-glass">
              <div className="ifc-pop-title">Show or hide</div>
              {(
                [
                  ["openings", "Openings (voids)"],
                  ["spaces", "Spaces"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  className="ifc-row"
                  role="switch"
                  aria-checked={layers[k]}
                  onClick={() => toggleLayer(k)}
                >
                  <span>
                    {label}
                    <small>{counts[k] > 0 ? `${counts[k]} in this model` : "none in this model"}</small>
                  </span>
                  <span className={`ifc-switch ${layers[k] ? "on" : ""}`}><i /></span>
                </button>
              ))}
            </div>
          )}

          {panel === "help" && (
            <div className="ifc-pop ifc-glass ifc-helpcard">
              <div className="ifc-pop-title">How to move around</div>
              <p><b>Orbit</b>: drag to rotate. Tap an object, then drag, to rotate around it.</p>
              <p><b>Pan</b>: drag to slide the view sideways.</p>
              <p><b>Walk / Fly</b>: hold the stick to move, drag the model to look. Fly adds ▲▼ for height.</p>
              <p><b>Any mode</b>: pinch or use the zoom bar to zoom. Two fingers drag to move.</p>
              <p><b>Double-tap</b> an object to zoom to it, or empty space to go home.</p>
              <p className="ifc-keys">Desktop: right-drag pans · wheel zooms · F focus · H hide · I isolate · 0 home · Esc deselect · W A S D move in Walk and Fly.</p>
            </div>
          )}

          {/* Info sheet */}
          {panel === "info" && selection && (
            <aside className="ifc-sheet ifc-glass">
              <div className="ifc-sheet-head">
                <h3>{selection.name}</h3>
                <button className="ifc-act ifc-x" aria-label="Close info" onClick={() => setPanel(null)}>✕</button>
              </div>
              <div className="gid">GlobalId: {selection.globalId}</div>
              {selection.psets.length === 0 && <div className="ifc-meta">No properties on this object.</div>}
              {selection.psets.map((s) => (
                <details key={s.name} open>
                  <summary>{s.name}</summary>
                  {s.properties.map((p) => (
                    <div className="ifc-prop-row" key={p.name}>
                      <span>{p.name}</span>
                      <span>{String(p.value ?? "-")}</span>
                    </div>
                  ))}
                </details>
              ))}
            </aside>
          )}
        </>
      )}

      {toast && <div className="ifc-toast">{toast}</div>}

      {progress && (
        <div className="ifc-overlay">
          <div className="ifc-spinner" />
          <div>{progress.label}</div>
          <div className="ifc-bar">
            <div className="ifc-bar-fill" style={{ width: `${progress.pct}%` }} />
          </div>
          <div className="ifc-meta">{Math.round(progress.pct)}% · {elapsed}s</div>
          {elapsed > 8 && <div className="ifc-meta">Large models can take a minute on phones. Keep this tab open.</div>}
        </div>
      )}

      {error && (
        <div className="ifc-overlay">
          <div className="ifc-error">{error}</div>
        </div>
      )}
    </div>
  );
}