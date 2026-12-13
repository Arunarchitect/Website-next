"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IfcParser, extractPropertiesOnDemand } from "@ifc-lite/parser";
import { GeometryProcessor } from "@ifc-lite/geometry";
import { Renderer } from "@ifc-lite/renderer";
import { createMeasure } from "./measure";
import { createWalker } from "./walk";
import { createMotion } from "./motion";
import { createArWalk } from "./arwalk";
import { createCapture } from "./capture";
import {
  add,
  asBox,
  BG,
  centerOf,
  clamp,
  cross,
  DEBUG,
  DOUBLE_TAP_MS,
  dot,
  DRAWING_FLIP,
  idsOfTypes,
  ifcToScene,
  KIND,
  len,
  lerp,
  LOOK_SENS,
  mix,
  MOVE_MS,
  MOVE_SPEED,
  mul,
  norm,
  OPENING_TYPES,
  PINCH_GAIN,
  readDrawingFrames,
  readDemolishedIds,
  readShift,
  SECTION_DEFAULT,
  SPACE_TYPES,
  SPEEDS,
  sub,
  toV3,
  typeNameOf,
  typeProductIds,
  VIEW_DIR,
  wait,
  ZOOM_K,
} from "./ifc-utils";
import type {
  Api,
  Box,
  DrawingDef,
  LayerKey,
  Mode,
  Panel,
  SectionState,
  Selection,
  V3,
} from "./ifc-utils";

export function useIfcViewer(file: File) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<Api | null>(null);
  const modeRef = useRef<Mode>("orbit");
  const speedRef = useRef(0);
  const sectionRef = useRef<SectionState>(SECTION_DEFAULT);

  const [mode, setModeState] = useState<Mode>("orbit");
  const [speedIdx, setSpeedIdx] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [progress, setProgress] = useState<{
    label: string;
    pct: number;
  } | null>({
    label: "Starting viewer…",
    pct: 2,
  });
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [hint, setHint] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    openings: false,
    spaces: false,
    types: false,
    demolished: true,
  });
  const [counts, setCounts] = useState<Record<LayerKey, number>>({
    openings: 0,
    spaces: 0,
    types: 0,
    demolished: 0,
  });
  const [hiddenInfo, setHiddenInfo] = useState({ hidden: 0, isolated: false });
  const [drawingList, setDrawingList] = useState<DrawingDef[]>([]);
  const [section, setSectionState] = useState<SectionState>(SECTION_DEFAULT);

  // Section state lives in a ref too, so the render loop reads it without re-running the effect.
  const updateSection = useCallback((patch: Partial<SectionState>) => {
    const next = { ...sectionRef.current, ...patch };
    sectionRef.current = next;
    setSectionState(next);
  }, []);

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
  const togglePanel = (p: Exclude<Panel, null>) =>
    setPanel((cur) => (cur === p ? null : p));

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = document.createElement("canvas");
    canvas.style.cssText =
      "width:100%;height:100%;display:block;touch-action:none";
    host.appendChild(canvas);

    const abort = new AbortController();
    const { signal } = abort;
    let frame = 0;
    let observer: ResizeObserver | undefined;
    let creep: ReturnType<typeof setInterval> | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    const t0 = performance.now();
    const clock = setInterval(
      () => setElapsed(Math.floor((performance.now() - t0) / 1000)),
      1000,
    );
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
        setError(
          "This browser does not support WebGPU. Try a recent Chrome or Edge, over HTTPS.",
        );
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
        onProgress: ({ percent }) =>
          set("Reading model data…", 10 + percent * 0.35),
      });
      if (signal.aborted) return;

      set("Building 3D geometry…", 45);
      creep = setInterval(
        () => set("Building 3D geometry…", pct + (95 - pct) * 0.04),
        250,
      );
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

      // ---- Layers (voids and type definitions hidden by default) ----
      const layerIds: Record<LayerKey, Set<number>> = {
        openings: new Set(idsOfTypes(store, OPENING_TYPES)),
        spaces: new Set(idsOfTypes(store, SPACE_TYPES)),
        types: new Set(typeProductIds(store)),
        demolished: new Set<number>(),
      };
      const layerShow: Record<LayerKey, boolean> = {
        openings: false,
        spaces: false,
        types: false,
        demolished: true,
      };
      if (DEBUG) {
        console.log("layer ids:", {
          openings: layerIds.openings.size,
          spaces: layerIds.spaces.size,
          types: layerIds.types.size,
        });
      }
      const rebuildHidden = () => {
        hiddenIds.clear();
        userHidden.forEach((id) => hiddenIds.add(id));
        (Object.keys(layerIds) as LayerKey[]).forEach((k) => {
          if (!layerShow[k]) layerIds[k].forEach((id) => hiddenIds.add(id));
        });
        setHiddenInfo({
          hidden: userHidden.size,
          isolated: isolatedIds !== null,
        });
      };
      rebuildHidden(); // applied before the first frame
      setCounts({
        openings: layerIds.openings.size,
        spaces: layerIds.spaces.size,
        types: layerIds.types.size,
        demolished: layerIds.demolished.size,
      });
      if (layerIds.openings.size > 0) {
        say(
          `${layerIds.openings.size} openings (voids) hidden. Layers menu to show them.`,
        );
      }

      // Decode the IFC text once; used by the status scan and the drawing cameras.
      let textPromise: Promise<string> | null = null;
      const getText = () =>
        (textPromise ??= file
          .arrayBuffer()
          .then((b) => new TextDecoder().decode(b)));

      // Demolished elements (Status = DEMOLISH). Visible by default, so no flash while this runs.
      (async () => {
        try {
          const ids = readDemolishedIds(await getText());
          if (signal.aborted || ids.length === 0) return;
          ids.forEach((id) => layerIds.demolished.add(id));
          rebuildHidden();
          setCounts((c) => ({ ...c, demolished: layerIds.demolished.size }));
          if (DEBUG) console.log("demolished ids:", layerIds.demolished.size);
        } catch (e) {
          console.warn("could not read demolished status", e);
        }
      })();

      // ---- Bonsai drawings ----
      // ---- Bonsai drawings ----
      const drawingDefs = idsOfTypes(store, ["IFCANNOTATION", "IfcAnnotation"])
        .map((id) => {
          const ep = extractPropertiesOnDemand(store, id).find(
            (s) => s.name === "EPset_Drawing",
          );
          if (!ep) return null;
          const tv = String(
            ep.properties.find((p) => p.name === "TargetView")?.value ?? "",
          );
          return {
            id,
            name: store.entities.getName(id) || `Drawing #${id}`,
            kind: KIND[tv] ?? (tv || "Other"),
            target: tv,
          };
        })
        .filter(
          (
            d,
          ): d is { id: number; name: string; kind: string; target: string } =>
            d !== null,
        );
      drawingDefs.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      );

      if (DEBUG) {
        const seen = new Set<string>();
        const wanted = [
          "GF WALL",
          "NORTH SECTION",
          "FRONT ELEVATION",
          "GF CEILING LEVELS",
        ];
        const picks = drawingDefs.filter((d) => {
          const byName = wanted.some((w) => d.name.toUpperCase().includes(w));
          const firstOfTarget = !seen.has(d.target);
          seen.add(d.target);
          return byName || firstOfTarget;
        });
        const dump = picks.map((d) => ({
          name: d.name,
          target: d.target,
          psets: extractPropertiesOnDemand(store, d.id).map((s) => ({
            set: s.name,
            props: Object.fromEntries(
              s.properties.map((p) => [p.name, p.value]),
            ),
          })),
        }));
        console.log("DRAWING DUMP", JSON.stringify(dump, null, 2));
      }

      type DrawingCam = { pos: V3; dir: V3; target: string };
      const drawingCams = new Map<number, DrawingCam>();
      const shift = readShift(result);
      if (DEBUG)
        console.log(
          "result keys:",
          Object.keys(result as object),
          "origin shift:",
          shift,
        );

      if (drawingDefs.length > 0) {
        setDrawingList(drawingDefs);
        (async () => {
          try {
            const text = await getText();
            const frames = readDrawingFrames(
              text,
              drawingDefs.map((d) => d.id),
            );
            const targetOf = new Map(
              drawingDefs.map((d) => [d.id, d.target] as const),
            );
            frames.forEach((f, id) => {
              drawingCams.set(id, {
                pos: ifcToScene(sub(f.pos, shift)),
                dir: mul(norm(ifcToScene(f.z)), DRAWING_FLIP), // from the model towards the camera
                target: targetOf.get(id) ?? "",
              });
            });
            if (DEBUG) {
              console.log(
                "drawing cameras:",
                drawingDefs.slice(0, 8).map((d) => ({
                  name: d.name,
                  kind: d.kind,
                  cam: drawingCams.get(d.id),
                })),
              );
              console.log(
                "model bounds (scene):",
                JSON.stringify(scene.getBounds()),
              );
            }
          } catch (e) {
            console.warn("could not read drawing cameras", e);
          }
        })();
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
      const snap = () => ({
        p: toV3(camera.getPosition()),
        t: toV3(camera.getTarget()),
      });
      const changed = (
        a: { p: V3 | null; t: V3 | null },
        b: { p: V3 | null; t: V3 | null },
      ) =>
        !!a.p &&
        !!a.t &&
        !!b.p &&
        !!b.t &&
        (len(sub(a.p, b.p)) > 1e-9 || len(sub(a.t, b.t)) > 1e-9);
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
        const k =
          (2 * d * Math.tan(fov / 2)) / Math.max(1, canvas.clientHeight);
        const m = add(mul(right, -dx * k), mul(up, dy * k));
        applyPose(add(s.p, m), add(s.t, m));
      };
      const panBy = (dx: number, dy: number) => {
        if (modeRef.current === "walk") return;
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
        if (modeRef.current === "walk") return;
        if (delta === 0) return;
        const r = canvas.getBoundingClientRect();
        if (libZoom === "ok")
          return camera.zoom(delta, false, cx, cy, r.width, r.height);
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
        const fwd =
          modeRef.current === "walk"
            ? norm({ x: viewDir.x, y: 0, z: viewDir.z })
            : viewDir;
        const speed = radius * MOVE_SPEED * SPEEDS[speedRef.current];
        const m = add(
          add(mul(fwd, my * speed * dt), mul(right, mx * speed * dt)),
          mul(up0, mv * speed * dt),
        );
        applyPose(add(s.p, m), add(s.t, m));
      };

      // ---- Camera glide for Home / Views / Focus / Drawings ----
      type Anim = { t0: number; dur: number; fp: V3; ft: V3; tp: V3; tt: V3 };
      let anim: Anim | null = null;
      const moveTo = (tp: V3, tt: V3) => {
        const s = snap();
        if (!s.p || !s.t) return applyPose(tp, tt);
        anim = {
          t0: performance.now(),
          dur: MOVE_MS,
          fp: s.p,
          ft: s.t,
          tp,
          tt,
        };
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

      const measure = createMeasure(
        host,
        canvas,
        renderer,
        () => ({
          hiddenIds,
          isolatedIds,
          section: sectionRef.current,
          bounds: b0,
        }),
        signal,
      );

      // Things you can walk through: doors, drawings, voids, spaces and type definitions.
      const passable = [
        ...idsOfTypes(store, [
          "IFCDOOR",
          "IfcDoor",
          "IFCDOORSTANDARDCASE",
          "IfcDoorStandardCase",
          "IFCANNOTATION",
          "IfcAnnotation",
        ]),
        ...layerIds.openings,
        ...layerIds.spaces,
        ...layerIds.types,
      ];
      const walker = createWalker(
        scene,
        camera,
        () => new Set([...passable, ...hiddenIds]),
        host,
        signal,
      );
      const motion = createMotion(
        host,
        camera,
        () => modeRef.current,
        say,
        signal,
      );
      const ar = createArWalk(host, camera, () => modeRef.current, say, signal);
      const photo = createCapture(host, canvas, renderer, say, signal);

      let last = performance.now(); // already there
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
        if (zoomRate !== 0)
          zoomBy(
            -zoomRate * dt60,
            canvas.clientWidth / 2,
            canvas.clientHeight / 2,
          );
        ar.update();
        if (!ar.active) motion.update();
        if (modeRef.current === "walk" || modeRef.current === "fly") {
          const kx = (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0);
          const ky = (keys.has("w") ? 1 : 0) - (keys.has("s") ? 1 : 0);
          const kv =
            (keys.has(" ") || keys.has("e") ? 1 : 0) -
            (keys.has("q") || keys.has("c") ? 1 : 0);
          const mx = clamp(moveX + kx, -1, 1);
          const my = clamp(moveY + ky, -1, 1);
          const mv = modeRef.current === "fly" ? clamp(moveV + kv, -1, 1) : 0;
          if (mx !== 0 || my !== 0 || mv !== 0) anim = null;
          if (ar.active) ar.nudge(mx, my, mv, dtSec);
          else if (modeRef.current === "walk") {
            if (!anim) walker.update(mx, my, SPEEDS[speedRef.current], dtSec);
          } else if (mx !== 0 || my !== 0 || mv !== 0) {
            move(mx, my, mv, dtSec);
          }
        }

        const sec = sectionRef.current;
        const cutPlane = sec.on && sec.mode === "plane";
        const cutBox = sec.on && sec.mode === "box";
        photo.update();
        renderer.render({
          selectedIds,
          hiddenIds,
          isolatedIds,
          clearColor: BG,
          sectionPlane: cutPlane
            ? {
                axis: sec.axis,
                position: sec.pos,
                enabled: true,
                flipped: sec.flip,
              }
            : undefined,
          clipBox:
            cutBox && b0
              ? {
                  enabled: true,
                  min: [
                    mix(b0.min.x, b0.max.x, sec.lo[0]),
                    mix(b0.min.y, b0.max.y, sec.lo[1]),
                    mix(b0.min.z, b0.max.z, sec.lo[2]),
                  ],
                  max: [
                    mix(b0.min.x, b0.max.x, sec.hi[0]),
                    mix(b0.min.y, b0.max.y, sec.hi[1]),
                    mix(b0.min.z, b0.max.z, sec.hi[2]),
                  ],
                }
              : undefined,
        });
        measure.update();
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
        drawing: (id) =>
          safe("Drawing", () => {
            const cam = drawingCams.get(id);
            const box = modelBox();
            if (!cam)
              return say("Drawing camera not ready yet, try again in a moment");
            if (!box) return say("Model bounds unavailable");
            camera.setOrbitCenter(null);

            const c = centerOf(box);
            const diag = Math.max(len(sub(box.max, box.min)), 1);
            // keep plan views just off the pole so the camera never sits exactly vertical
            const dir =
              Math.abs(cam.dir.y) > 0.98
                ? { ...cam.dir, z: cam.dir.z + 0.02 }
                : cam.dir;
            const isPlan =
              cam.target === "PLAN_VIEW" ||
              cam.target === "REFLECTED_PLAN_VIEW";
            const plausible = len(sub(cam.pos, c)) < diag * 3;

            if (!isPlan && plausible) {
              // real camera position, looking along the drawing's view direction
              const view = mul(dir, -1);
              const ahead = dot(sub(c, cam.pos), view);
              moveTo(
                cam.pos,
                add(
                  cam.pos,
                  mul(view, ahead > diag * 0.05 ? ahead : diag * 0.5),
                ),
              );
            } else {
              frameBox(box, dir);
              if (!isPlan)
                say(
                  "Camera position looks off the model, showing its direction only",
                );
            }
          }),
        focus: () =>
          safe("Focus", () => {
            if (currentId === null) return say("Tap an object first");
            const box =
              currentBox ?? asBox(scene.getEntityBoundingBox(currentId));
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
        boxAroundSelection: () =>
          safe("Section box", () => {
            if (currentId === null) return say("Tap an object first");
            const box =
              currentBox ?? asBox(scene.getEntityBoundingBox(currentId));
            const mb = modelBox();
            if (!box || !mb) return say("No bounding box for this object");
            const size = Math.max(
              box.max.x - box.min.x,
              box.max.y - box.min.y,
              box.max.z - box.min.z,
              0.5,
            );
            const pad = size * 0.1;
            const f = (v: number, a: number, b: number) =>
              clamp((v - a) / Math.max(b - a, 1e-6), 0, 1);
            updateSection({
              on: true,
              mode: "box",
              lo: [
                f(box.min.x - pad, mb.min.x, mb.max.x),
                f(box.min.y - pad, mb.min.y, mb.max.y),
                f(box.min.z - pad, mb.min.z, mb.max.z),
              ],
              hi: [
                f(box.max.x + pad, mb.min.x, mb.max.x),
                f(box.max.y + pad, mb.min.y, mb.max.y),
                f(box.max.z + pad, mb.min.z, mb.max.z),
              ],
            });
            setPanel("section");
          }),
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
          walker.reset(m);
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
      window.addEventListener(
        "keydown",
        (e) => {
          if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
          const k = e.key.toLowerCase();
          const m = modeRef.current;
          if (
            (m === "walk" || m === "fly") &&
            ["w", "a", "s", "d", " ", "e", "q", "c"].includes(k)
          ) {
            if (k === " ") e.preventDefault();
            keys.add(k);
            return;
          }
          if (k === "escape") clearSelection();
          else if (k === "0" || k === "home") apiRef.current?.home();
          else if (k === "f") apiRef.current?.focus();
          else if (k === "h") apiRef.current?.hide();
          else if (k === "i") apiRef.current?.isolate();
        },
        { signal },
      );
      window.addEventListener(
        "keyup",
        (e) => keys.delete(e.key.toLowerCase()),
        { signal },
      );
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

      canvas.addEventListener(
        "pointerdown",
        (e) => {
          anim = null;
          setHint(false);
          // keep the info sheet and the section controls open while the model is touched
          setPanel((p) => (p === "info" || p === "section" ? p : null));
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
        },
        { signal },
      );

      canvas.addEventListener(
        "pointermove",
        (e) => {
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
            else if (ar.active) ar.turn(dx);
            else if (motion.active) motion.turn(dx);
            else look(dx, dy);
          } else if (pointers.size === 2) {
            const t = twoFinger();
            const r = canvas.getBoundingClientRect();
            if (lastDist > 0 && t.dist > 0) {
              zoomBy(
                Math.log(lastDist / t.dist) * PINCH_GAIN,
                t.center.x - r.left,
                t.center.y - r.top,
              );
            }
            panBy(t.center.x - lastCenter.x, t.center.y - lastCenter.y);
            lastDist = t.dist;
            lastCenter = t.center;
          }
        },
        { signal },
      );

      const endPointer = (e: PointerEvent) => {
        pointers.delete(e.pointerId);
        if (pointers.size === 1) wantPan = modeRef.current === "pan";
      };
      canvas.addEventListener("pointerup", endPointer, { signal });
      canvas.addEventListener("pointercancel", endPointer, { signal });

      canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          anim = null;
          const r = canvas.getBoundingClientRect();
          zoomBy(e.deltaY, e.clientX - r.left, e.clientY - r.top);
        },
        { signal, passive: false },
      );
      canvas.addEventListener("contextmenu", (e) => e.preventDefault(), {
        signal,
      });

      canvas.addEventListener(
        "click",
        async (e) => {
          if (moved > 6) return; // was a drag or pinch
          if (measure.active) {
            const r = canvas.getBoundingClientRect();
            measure.tap(e.clientX - r.left, e.clientY - r.top);
            return;
          }
          const tapT = performance.now();
          const isDouble = tapT - lastTapT < DOUBLE_TAP_MS;
          lastTapT = tapT;

          const r = canvas.getBoundingClientRect();
          const hit = await renderer.pick(
            e.clientX - r.left,
            e.clientY - r.top,
            { hiddenIds, isolatedIds },
          );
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
            ifcType: typeNameOf(store, hit.expressId),
            psets: extractPropertiesOnDemand(store, hit.expressId),
          });
          setPanel("info");

          // double-tap an object = zoom to it
          if (again) apiRef.current?.focus();
        },
        { signal },
      );
    }

    start().catch((err) => {
      console.error(err);
      clearInterval(creep);
      if (!signal.aborted) {
        setProgress(null);
        setError(
          "Could not load this model. See the browser console for details.",
        );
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
  }, [file, updateSection]);

  return {
    hostRef,
    apiRef,
    mode,
    changeMode,
    speedIdx,
    cycleSpeed,
    panel,
    setPanel,
    togglePanel,
    progress,
    elapsed,
    error,
    toast,
    hint,
    selection,
    layers,
    toggleLayer,
    counts,
    hiddenInfo,
    drawingList,
    section,
    updateSection,
  };
}
