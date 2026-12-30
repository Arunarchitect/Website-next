"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IfcParser, extractPropertiesOnDemand } from "@ifc-lite/parser";
import { GeometryProcessor } from "@ifc-lite/geometry";
import { Renderer } from "@ifc-lite/renderer";
import { createMeasure } from "./measure";
import { createWalker, sceneSource } from "./walk";
import type { SceneLike } from "./walk";
import { WalkCollisionWorld } from "./walkcore/walkCollisionWorld";
import { createExplain, EXPLAIN_OFF } from "./explain";
import type { ExplainState } from "./explain";
import { createDescriber } from "./labels";
import { createOpenables } from "./openables";
import { createElectrical, ELEC_DEFAULT, hasElectrical, readElectrical } from "./electrical";
import type { ElecData, ElecOptions } from "./electrical";
import { readSheets } from "./elevations";
import type { Piece } from "./elevations";
import { elecPdf } from "./elecPdf";
import { readLinear } from "./linear";
import { createMotion } from "./motion";
import { createArWalk } from "./arwalk";
import { createCapture } from "./capture";
import { createDrawingView } from "./drawing";
import { distance, mapToLatLon, readSite, sunLighting } from "./sun";
import { createHeatmap } from "./heat";
import { useSun } from "./useSun";
import { readModel, select } from "./drawing";
import { HIGHLIGHT, readStats } from "./stats";
import {
  add,
  asBox,
  BG,
  BOOST_DELAY,
  BOOST_MAX,
  BOOST_RAMP,
  centerOf,
  clamp,
  cross,
  DEBUG,
  DEFAULT_SPEED_IDX,
  DOUBLE_TAP_MS,
  idsOfTypes,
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
  ORBIT_GAIN,
  PINCH_GAIN,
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
  WHEEL_GAIN,
  WHEEL_MAX,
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
  const speedRef = useRef(DEFAULT_SPEED_IDX);
  const sectionRef = useRef<SectionState>(SECTION_DEFAULT);

  const [mode, setModeState] = useState<Mode>("orbit");
  const [speedIdx, setSpeedIdx] = useState(DEFAULT_SPEED_IDX);
  const [panel, setPanel] = useState<Panel>(null);
  const [progress, setProgress] = useState<{
    label: string;
    pct: number;
  } | null>({ label: "Starting viewer…", pct: 2 });
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [hint, setHint] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    openings: false,
    spaces: false,
    types: false,
    demolished: false,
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
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const [explain, setExplain] = useState<ExplainState>(EXPLAIN_OFF);
  const [elec, setElec] = useState<ElecOptions>(ELEC_DEFAULT);
  const [elecData, setElecData] = useState<ElecData | null>(null); // null until first switched on
  const [elecAny, setElecAny] = useState(false); // the model has electrical fixtures
  const updateElec = (patch: Partial<ElecOptions>) => {
    const next = { ...elec, ...patch };
    setElec(next);
    apiRef.current?.electrical(next);
  };
  const { setIfcSite, sunRef, ...sunUi } = useSun(file.name);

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
      const hiddenIds = new Set<number>(); // user-hidden + switched-off layers
      const userHidden = new Set<number>();
      let isolatedIds: Set<number> | null = null;
      let currentId: number | null = null;
      let currentBox: Box | null = null;
      let selPivot: V3 | null = null; // centre of the selected object
      let dragPivot: V3 | null = null; // pivot fixed for one drag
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
        demolished: false, // demolished elements hidden by default
      };
      if (DEBUG) {
        console.log("layer ids:", {
          openings: layerIds.openings.size,
          spaces: layerIds.spaces.size,
          types: layerIds.types.size,
        });
      }

      // Bumped on every rebuild, so the walker's ignore set is only rebuilt when something changed.
      let hiddenVersion = 0;
      const rebuildHidden = () => {
        hiddenVersion++;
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
      // ---- Undo / redo for hide, isolate, show all ----
      type Snap = { hidden: number[]; iso: number[] | null };
      const undoStack: Snap[] = [];
      const redoStack: Snap[] = [];
      const snapNow = (): Snap => ({
        hidden: [...userHidden],
        iso: isolatedIds ? [...isolatedIds] : null,
      });
      const reportHistory = () =>
        setHistory({ undo: undoStack.length, redo: redoStack.length });
      const pushUndo = () => {
        undoStack.push(snapNow());
        if (undoStack.length > 100) undoStack.shift();
        redoStack.length = 0;
        reportHistory();
      };
      const restore = (s: Snap) => {
        userHidden.clear();
        s.hidden.forEach((id) => userHidden.add(id));
        isolatedIds = s.iso ? new Set(s.iso) : null;
        rebuildHidden();
      };
      const undo = () => {
        const s = undoStack.pop();
        if (!s) return say("Nothing to undo");
        redoStack.push(snapNow());
        restore(s);
        reportHistory();
      };
      const redo = () => {
        const s = redoStack.pop();
        if (!s) return say("Nothing to redo");
        undoStack.push(snapNow());
        restore(s);
        reportHistory();
      };

      // ---- Search (Bonsai-style query) ----
      let searchModel: ReturnType<typeof readModel> | null = null;
      const unionBox = (ids: number[]): Box | null => {
        let b: Box | null = null;
        for (const id of ids) {
          const x = asBox(scene.getEntityBoundingBox(id));
          if (!x) continue;
          b = b
            ? {
                min: {
                  x: Math.min(b.min.x, x.min.x),
                  y: Math.min(b.min.y, x.min.y),
                  z: Math.min(b.min.z, x.min.z),
                },
                max: {
                  x: Math.max(b.max.x, x.max.x),
                  y: Math.max(b.max.y, x.max.y),
                  z: Math.max(b.max.z, x.max.z),
                },
              }
            : { min: { ...x.min }, max: { ...x.max } };
        }
        return b;
      };
      if (layerIds.openings.size > 0) {
        say(
          `${layerIds.openings.size} openings (voids) hidden. Layers menu to show them.`,
        );
      }

      // Decode the IFC text once; used by the status scan and the drawing view.
      let textPromise: Promise<string> | null = null;
      const getText = () =>
        (textPromise ??= file
          .arrayBuffer()
          .then((b) => new TextDecoder().decode(b)));

      // Demolished elements (Status = DEMOLISH).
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
      const drawingProps = (id: number) =>
        extractPropertiesOnDemand(store, id).find(
          (s) => s.name === "EPset_Drawing",
        )?.properties;
      const drawingDefs: DrawingDef[] = [];
      idsOfTypes(store, ["IFCANNOTATION", "IfcAnnotation"]).forEach((id) => {
        const props = drawingProps(id);
        if (!props) return;
        const target = String(
          props.find((p) => p.name === "TargetView")?.value ?? "",
        );
        drawingDefs.push({
          id,
          name: store.entities.getName(id) || `Drawing #${id}`,
          kind: KIND[target] ?? (target || "Other"),
        });
      });
      drawingDefs.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
      if (drawingDefs.length > 0) setDrawingList(drawingDefs);
      const shift = readShift(result);

      // Walk/Fly input
      let moveX = 0;
      let moveY = 0;
      let moveV = 0;
      let heldFor = 0; // seconds of continuous movement input (drives the speed boost)
      const keys = new Set<string>();

      const modelBox = () => asBox(scene.getBounds());
      const b0 = modelBox();
      const radius = b0 ? Math.max(len(sub(b0.max, b0.min)) / 2, 1) : 10;

      // Middle of the building in IFC model metres (Z up): median of the main building parts,
      // so a large terrain or site surface doesn't pull it away. Falls back to the model box.
      const buildingCentre = (): { x: number; y: number } | null => {
        const T = ["WALL", "WALLSTANDARDCASE", "SLAB", "ROOF", "COLUMN", "BEAM", "DOOR", "WINDOW", "STAIR"];
        const ids = idsOfTypes(store, T.flatMap((t) => [`IFC${t}`, `Ifc${t[0]}${t.slice(1).toLowerCase()}`]));
        const xs: number[] = [];
        const zs: number[] = [];
        for (const id of ids) {
          const b = asBox(scene.getEntityBoundingBox(id));
          if (!b) continue;
          xs.push((b.min.x + b.max.x) / 2);
          zs.push((b.min.z + b.max.z) / 2);
        }
        const mid = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
        let sx: number, sz: number;
        if (xs.length) {
          sx = mid(xs);
          sz = mid(zs);
        } else if (b0) {
          sx = (b0.min.x + b0.max.x) / 2;
          sz = (b0.min.z + b0.max.z) / 2;
        } else return null;
        // Renderer (Y up, origin-shifted) → IFC model: x = x + shift, y = -z + shift.
        return { x: sx + shift.x, y: -sz + shift.y };
      };

      // Location and true north for the sun. With map georeferencing (IfcMapConversion), use
      // where the building really is: IfcSite lat/lon often describes the model origin, which
      // can be hundreds of metres away. Without it, the IfcSite lat/lon as before.
      getText()
        .then((text) => {
          if (signal.aborted) return;
          const site = readSite(text);
          const c = site.geo ? buildingCentre() : null;
          let at = site.geo && c ? mapToLatLon(site.geo, c.x, c.y) : null;
          // Guard against odd units/CRS: ignore a result far (> 20 km) from the IfcSite lat/lon.
          if (at && site.lat !== undefined && site.lon !== undefined) {
            const d = distance(at, { lat: site.lat, lon: site.lon });
            if (d > 20000) at = null;
            else if (DEBUG) console.log(`site: building is ${Math.round(d)} m from IfcSite lat/lon`);
          }
          if (at && !(Math.abs(at.lat) <= 90 && Math.abs(at.lon) <= 180)) at = null;
          setIfcSite({
            ...(at ? { lat: at.lat, lon: at.lon } : site.lat !== undefined ? { lat: site.lat, lon: site.lon } : {}),
            ...(site.front !== undefined ? { front: site.front } : {}),
          });
        })
        .catch((e) => console.warn("could not read the site location", e));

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
        // Orthographic zoom changes only the view size, so the pose check below would misfire.
        if (libZoom === "ok" || camera.getProjectionMode() === "orthographic")
          return camera.zoom(delta, false, cx, cy, r.width, r.height);
        if (libZoom === "unknown") {
          const before = snap();
          camera.zoom(delta, false, cx, cy, r.width, r.height);
          if (changed(before, snap())) {
            libZoom = "ok";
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
        const yaw = Math.atan2(f.x, f.z) - dx * LOOK_SENS; // drag right = look right
        const pitch = clamp(
          Math.asin(clamp(f.y, -1, 1)) - dy * LOOK_SENS,
          -1.45,
          1.45,
        );
        const nf: V3 = {
          x: Math.sin(yaw) * Math.cos(pitch),
          y: Math.sin(pitch),
          z: Math.cos(yaw) * Math.cos(pitch),
        };
        applyPose(s.p, add(s.p, mul(nf, dist)));
      };
      const move = (
        mx: number,
        my: number,
        mv: number,
        dt: number,
        boost = 1,
      ) => {
        const s = snap();
        if (!s.p || !s.t) return;
        const up0: V3 = { x: 0, y: 1, z: 0 };
        const viewDir = norm(sub(s.t, s.p));
        const right = norm(cross(viewDir, up0));
        const fwd =
          modeRef.current === "walk"
            ? norm({ x: viewDir.x, y: 0, z: viewDir.z })
            : viewDir;
        const speed = radius * MOVE_SPEED * SPEEDS[speedRef.current] * boost;
        const m = add(
          add(mul(fwd, my * speed * dt), mul(right, mx * speed * dt)),
          mul(up0, mv * speed * dt),
        );
        applyPose(add(s.p, m), add(s.t, m));
      };

      // ---- Camera glide for Home / Views / Focus ----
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

      // Boxes for Auto measure, built on first use.
      const itemsOf = (types: string[]) =>
        idsOfTypes(store, types).flatMap((id) => {
          const box = asBox(scene.getEntityBoundingBox(id));
          return box
            ? [{ id, name: store.entities.getName(id) || `#${id}`, box }]
            : [];
        });
      let autoCache: {
        rooms: ReturnType<typeof itemsOf>;
        openings: ReturnType<typeof itemsOf>;
      } | null = null;
      const autoItems = () =>
        (autoCache ??= {
          rooms: itemsOf(["IFCSPACE", "IfcSpace"]),
          openings: itemsOf([
            "IFCDOOR",
            "IfcDoor",
            "IFCDOORSTANDARDCASE",
            "IfcDoorStandardCase",
            "IFCWINDOW",
            "IfcWindow",
            "IFCWINDOWSTANDARDCASE",
            "IfcWindowStandardCase",
          ]),
        });

      const measure = createMeasure(
        host,
        canvas,
        renderer,
        () => ({
          hiddenIds,
          isolatedIds,
          section: sectionRef.current,
          bounds: b0,
          selected: currentBox,
          get rooms() {
            return autoItems().rooms;
          },
          get openings() {
            return autoItems().openings;
          },
        }),
        signal,
        say,
      );

      // Walk straight through: doors, drawings, building element proxies, voids, spaces, type definitions.
      const passable = [
        ...idsOfTypes(store, [
          "IFCDOOR",
          "IfcDoor",
          "IFCDOORSTANDARDCASE",
          "IfcDoorStandardCase",
          "IFCANNOTATION",
          "IfcAnnotation",
          "IFCBUILDINGELEMENTPROXY",
          "IfcBuildingElementProxy",
        ]),
        ...layerIds.openings,
        ...layerIds.spaces,
        ...layerIds.types,
      ];

      // Ground only: you stand on these but they never block you sideways.
      // (If a tall slab acts like a wall or podium, remove the slab types here.)
      const floorLike = new Set<number>(
        idsOfTypes(store, [
          "IFCSLAB",
          "IfcSlab",
          "IFCCOVERING",
          "IfcCovering",
          "IFCSLABSTANDARDCASE",
          "IfcSlabStandardCase",
          "IFCSLABELEMENTEDCASE",
          "IfcSlabElementedCase",
        ]),
      );

      // Cached so the ignore set is not rebuilt every frame.
      let ignoreCache: Set<number> | null = null;
      let ignoreVer = -1;
      const walkIgnore = () => {
        if (!ignoreCache || ignoreVer !== hiddenVersion) {
          ignoreCache = new Set([...passable, ...hiddenIds, ...openables.passable]);
          ignoreVer = hiddenVersion;
        }
        return ignoreCache;
      };

      const walker = createWalker(
        scene,
        camera,
        walkIgnore,
        host,
        signal,
        () => floorLike,
        say,
        (id) =>
          `${typeNameOf(store, id)} "${store.entities.getName(id) || "#" + id}" (#${id})`,
      );
      const motion = createMotion(
        host,
        camera,
        () => modeRef.current,
        say,
        signal,
      );
      const ar = createArWalk(host, camera, () => modeRef.current, say, signal);
      let labelsReady = () => true; // set once the electrical labels exist
      const photo = createCapture(host, canvas, renderer, say, signal, () => labelsReady());
      const sheet = createDrawingView(
        host,
        canvas,
        renderer,
        getText,
        shift,
        say,
        signal,

        () => b0,
      );
      const heat = createHeatmap(renderer, canvas); // solar heat-map colours (Sun panel)
      // Space stats: colour spaces by zone. The heat map and drawings take priority.
      type ZoneScene = {
        setColorOverrides?: (m: Map<number, [number, number, number, number]>, d: unknown, p: unknown) => void;
        clearColorOverrides?: () => void;
      };
      type Rgba = [number, number, number, number];
      let zoneBase: Map<number, Rgba> | null = null; // colour by zone
      let hiIds: Set<number> | null = null; // spaces picked in the stats, drawn in the highlight colour
      let zoneWant: Map<number, Rgba> | null = null;
      const recompose = () => {
        if (!zoneBase && !hiIds) {
          zoneWant = null;
          return;
        }
        const m = new Map<number, Rgba>(zoneBase ?? []);
        hiIds?.forEach((id) => m.set(id, HIGHLIGHT));
        zoneWant = m;
      };
      let zoneShown: Map<number, [number, number, number, number]> | null = null;
      const syncZones = () => {
        if (heat.on) {
          zoneShown = null; // the heat map owns the colours now; re-apply when it turns off
          return;
        }
        const want = sheet.active ? null : zoneWant;
        if (want === zoneShown) return;
        const sc = scene as unknown as ZoneScene;
        if (want) {
          const device = renderer.getGPUDevice();
          const pipeline = renderer.getPipeline();
          if (!device || !pipeline || !sc.setColorOverrides) return; // try next frame
          sc.setColorOverrides(want, device, pipeline);
        } else sc.clearColorOverrides?.();
        zoneShown = want;
      };
      const showSpacesLayer = () => {
        if (layerShow.spaces) return;
        layerShow.spaces = true;
        setLayers((l) => ({ ...l, spaces: true }));
        rebuildHidden();
      };

      // Explain and Identify look through these: they enclose or annotate real objects.
      const notObjects = [
        ...idsOfTypes(store, [
          "IFCSPATIALZONE",
          "IfcSpatialZone",
          "IFCVIRTUALELEMENT",
          "IfcVirtualElement",
          "IFCANNOTATION",
          "IfcAnnotation",
          "IFCGRID",
          "IfcGrid",
        ]),
        ...layerIds.openings,
        ...layerIds.spaces,
      ];
      let skipCache: Set<number> | null = null;
      let skipVer = -1;
      const explainSkip = () => {
        if (!skipCache || skipVer !== hiddenVersion) {
          skipCache = new Set([...notObjects, ...hiddenIds]);
          skipVer = hiddenVersion;
        }
        return skipCache;
      };

      // Object being explained. Highlighted without touching the user's selection.
      let explainIds: Set<number> | null = null;
      const explainer = createExplain(
        host,
        canvas,
        renderer,
        {
          view: () => ({ hiddenIds: explainSkip(), isolatedIds }),
          describe: createDescriber(store, (id) =>
            asBox(scene.getEntityBoundingBox(id)),
          ),
          boxOf: (id) => asBox(scene.getEntityBoundingBox(id)),
          highlight: (id) => {
            explainIds = id === null ? null : new Set([id]);
          },
          onChange: (s) => {
            if (!signal.aborted) setExplain(s);
          },
          say,
        },
        signal,
      );

      // Drawers and shutters that open in Walk and Fly.
      let insideIds: Set<number> | null = null; // contents picked on the drawer's card
      const openables = createOpenables(
        host,
        canvas,
        renderer,
        {
          store,
          view: () => ({ hiddenIds, isolatedIds }),
          skip: () => [...notObjects, ...layerIds.types],
          highlight: (ids) => {
            insideIds = ids;
          },
          onMoved: () => {
            hiddenVersion++; // an open drawer is walked through
          },
          say,
        },
        signal,
      );

      // Electrical labels: tag, comment and height above the finished floor.
      setElecAny(hasElectrical(store));
      // Side distances: rays through the walk geometry, which is indexed. Curtains and the
      // fixtures themselves are looked through; doors count as openings.
      let elecWorld: WalkCollisionWorld | null = null;
      const elecSkip = new Set<number>();
      let elecWallsOnly: Set<number> | null = null;
      let elecOnly: Set<number> | null = null; // when set, rays meet only these
      const elecRay = (o: V3, d: V3, max: number) => {
        elecWorld ??= new WalkCollisionWorld(sceneSource(scene as unknown as SceneLike), {
          collidable: (id) =>
            (!elecOnly || elecOnly.has(id)) &&
            !elecSkip.has(id) &&
            !explainSkip().has(id) &&
            (!isolatedIds || isolatedIds.has(id)) &&
            !/curtain(?!\s*wall)/i.test(store.entities.getName(id) ?? ""),
        });
        return elecWorld.raycast(o.x, o.y, o.z, d.x, d.y, d.z, max);
      };
      // Read once; the labels and the electrician's PDF share it.
      let elecFound: ElecData | null = null;
      const loadElectrical = async () => {
        searchModel ??= readModel(await getText());
        if (signal.aborted) return null;
        if (!elecFound) {
          const read = readElectrical(
            searchModel,
            (id) => asBox(scene.getEntityBoundingBox(id)),
            shift.z,
            layerIds.demolished,
          );
          const source = sceneSource(scene as unknown as SceneLike);
          const pieces = (id: number) => source.pieces(id) as Iterable<Piece> | undefined;
          elecFound = { ...read, linear: readLinear(searchModel, read.fixtures, read.floors, pieces, layerIds.demolished) };
          elecFound.fixtures.forEach((f) => elecSkip.add(f.id));
        }
        return elecFound;
      };
      // The rooms for the electrician's PDF: walls, points and what is in each picture.
      const readRooms = async () => {
        const data = await loadElectrical();
        if (!data || !searchModel) return null;
        openables.closeAll(); // the pictures show the room as built
        const source = sceneSource(scene as unknown as SceneLike);
        const sheets = readSheets({
          model: searchModel,
          data,
          boxOf: (id) => asBox(scene.getEntityBoundingBox(id)),
          piecesOf: (id) => source.pieces(id),
          skip: layerIds.demolished,
        });
        return { sheets, source };
      };
      const electrical = createElectrical(
        host,
        canvas,
        renderer,
        {
          view: () => ({
            hiddenIds: explainSkip(), // rays also pass through spaces and annotations
            isolatedIds,
            model: hiddenVersion,
            version: `${hiddenVersion}|${JSON.stringify(sectionRef.current)}`,
          }),
          walls: (o, d, max) => {
            elecWallsOnly ??= new Set(
              idsOfTypes(
                store,
                ["Wall", "WallStandardCase", "CurtainWall", "Column"].flatMap((t) => [`IFC${t.toUpperCase()}`, `Ifc${t}`]),
              ),
            );
            elecOnly = elecWallsOnly;
            const hit = elecRay(o, d, max);
            elecOnly = null;
            return hit;
          },
          cast: (o, d, max) => elecRay(o, d, max),
          clipped: (p) => {
            const s = sectionRef.current;
            if (!s.on || !b0) return false;
            const at = [p.x, p.y, p.z];
            const lo = [b0.min.x, b0.min.y, b0.min.z];
            const hi = [b0.max.x, b0.max.y, b0.max.z];
            if (s.mode === "box")
              return at.some((n, i) => n < mix(lo[i], hi[i], s.lo[i]) || n > mix(lo[i], hi[i], s.hi[i]));
            const i = s.axis === "side" ? 0 : s.axis === "down" ? 1 : 2;
            const cut = mix(lo[i], hi[i], s.pos / 100);
            return s.flip ? at[i] < cut : at[i] > cut;
          },
          load: loadElectrical,
          onData: setElecData,
          say,
        },
        signal,
      );

      labelsReady = () => electrical.ready;

      const phone = window.matchMedia("(pointer: coarse)").matches;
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
        if (zoomRate !== 0)
          zoomBy(
            -zoomRate * dt60,
            canvas.clientWidth / 2,
            canvas.clientHeight / 2,
          );
        ar.update();
        if (!ar.active) motion.update();
        let isMoving = false;
        if (modeRef.current === "walk" || modeRef.current === "fly") {
          const kx = (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0);
          const ky = (keys.has("w") ? 1 : 0) - (keys.has("s") ? 1 : 0);
          const kv =
            (keys.has(" ") || keys.has("e") ? 1 : 0) -
            (keys.has("q") || keys.has("c") ? 1 : 0);
          const mx = clamp(moveX + kx, -1, 1);
          const my = clamp(moveY + ky, -1, 1);
          const mv = modeRef.current === "fly" ? clamp(moveV + kv, -1, 1) : 0;
          const moving = mx !== 0 || my !== 0 || mv !== 0;
          isMoving = moving;
          if (moving) anim = null;
          // Chosen speed at first, faster the longer the input is held, reset on release.
          heldFor = moving ? heldFor + dtSec : 0;
          const boost =
            1 +
            clamp((heldFor - BOOST_DELAY) / BOOST_RAMP, 0, 1) * (BOOST_MAX - 1);
          if (ar.active) ar.nudge(mx, my, mv, dtSec);
          else if (modeRef.current === "walk") {
            if (!anim)
              walker.update(mx, my, SPEEDS[speedRef.current] * boost, dtSec);
          } else if (moving) {
            move(mx, my, mv, dtSec, boost);
          }
        } else heldFor = 0;

        const sec = sectionRef.current;
        const cutPlane = sec.on && sec.mode === "plane";
        const cutBox = sec.on && sec.mode === "box";
        photo.update();
        heat.update(sunRef.current, !sheet.active); // drawings keep their own colours
        syncZones();
        openables.update(
          (modeRef.current === "walk" || modeRef.current === "fly") &&
            !ar.active &&
            !measure.active &&
            !explainIds, // its labels need the room
          modeRef.current === "walk",
        );
        renderer.render({
          selectedIds: insideIds ?? explainIds ?? selectedIds,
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
          ...(sheet.active ? {} : sunLighting(sunRef.current, phone)), // drawings stay flat
          ...(sheet.active ? {} : heat.options(sunRef.current)), // solar heat map lighting
          ...(zoneShown && !heat.on ? { emphasizeOverrides: true } : {}), // zone colours stand out
          ...sheet.overrides(hiddenIds, isolatedIds), // must stay last
        });
        sheet.afterRender();
        measure.update();
        sheet.update();
        electrical.update(!sheet.active && !ar.active);
        explainer.update(
          (modeRef.current === "walk" || modeRef.current === "fly") &&
            !ar.active &&
            !measure.active,
          isMoving,
        );
        frame = requestAnimationFrame(draw);
      };
      draw();
      setProgress(null);
      clearInterval(clock);
      setHint(true);
      hintTimer = setTimeout(() => setHint(false), 8000);

      const clearSelection = () => {
        if (hiIds) {
          hiIds = null;
          recompose();
        }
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
            sheet.close();
            const box = modelBox();
            if (!box) return say("Model bounds unavailable");
            camera.setOrbitCenter(null);
            frameBox(box, VIEW_DIR.iso);
          }),
        fitAll: () =>
          safe("Fit all", () => {
            anim = null;
            if (sheet.active) {
              selPivot = null;
              return sheet.fit(); // inside a drawing: fit the sheet
            }
            const box = modelBox();
            if (!box) return say("Model bounds unavailable");
            camera.setOrbitCenter(null);
            frameBox(box, currentDir()); // 3D: keep the current viewing angle
          }),
        view: (v) =>
          safe(`View ${v}`, () => {
            sheet.close();
            const box = modelBox();
            if (!box) return say("Model bounds unavailable");
            camera.setOrbitCenter(null);
            frameBox(box, VIEW_DIR[v]);
          }),
        drawing: (id) => {
          if (modeRef.current !== "orbit") {
            modeRef.current = "orbit";
            setModeState("orbit");
            apiRef.current?.modeChanged("orbit");
          }
          anim = null;
          camera.setOrbitCenter(null);
          sheet
            .open(
              id,
              Object.fromEntries(
                drawingProps(id)?.map((p) => [p.name, p.value]) ?? [],
              ),
              hiddenIds,
              drawingDefs.find((d) => d.id === id)?.name,
            )
            .catch((e) => say(`Drawing failed: ${String(e)}`));
        },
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
          if (selectedIds.size === 0) return say("Tap an object first");
          pushUndo();
          selectedIds.forEach((id) => userHidden.add(id));
          rebuildHidden();
          clearSelection();
        },
        isolate: () => {
          if (selectedIds.size === 0) return say("Tap an object first");
          pushUndo();
          isolatedIds = new Set(selectedIds);
          rebuildHidden();
        },
        showAll: () => {
          pushUndo();
          userHidden.clear();
          isolatedIds = null;
          rebuildHidden();
        },
        undo,
        redo,
        explain: (action) => explainer[action](),
        identify: (on) => explainer.setIdentify(on),
        voice: (on) => explainer.setVoice(on),
        search: async (raw: string) => {
          const text = raw.trim();
          if (!text) return 0;
          try {
            searchModel ??= readModel(await getText());
            if (signal.aborted) return 0;
            // Plain words become a name search: "stair" -> Name=*stair*
            const q =
              /[=<>]/.test(text) || /^!?Ifc\w+/i.test(text)
                ? text
                : `Name=*${text}*`;
            const ids = [...select(searchModel, q)].filter((id) =>
              scene.getEntityBoundingBox(id),
            );
            selectedIds.clear();
            ids.forEach((id) => selectedIds.add(id));
            if (ids.length === 0) {
              clearSelection();
              return 0;
            }
            currentId = ids[0];
            currentBox = unionBox(ids);
            selPivot = currentBox ? centerOf(currentBox) : null;
            setSelection({
              id: ids[0],
              name: `${ids.length} found`,
              globalId: "",
              ifcType: "",
              psets: [],
            });
            if (currentBox && !sheet.active) {
              camera.setOrbitCenter(selPivot);
              frameBox(currentBox, currentDir(), 2.2);
            }
            return ids.length;
          } catch (e) {
            say(`Search failed: ${String(e)}`);
            return 0;
          }
        },
        clear: clearSelection,
        electrical: (o) => electrical.set(o),
        elecRooms: async () => {
          try {
            const read = await readRooms();
            if (!read) return [];
            const { rooms } = read.sheets;
            if (rooms.length === 0) say("No rooms (IfcSpace) with electrical points in this model");
            return rooms.map((r) => ({ id: r.id, no: r.no, name: r.name, storey: r.storey, points: r.points.length + r.ceiling.length }));
          } catch (e) {
            console.error("electrical rooms", e);
            say(`Could not read the rooms: ${String(e)}`);
            return [];
          }
        },
        elecPdf: async (style, { blankWalls, lengths }, rooms) => {
          try {
            const read = await readRooms();
            if (!read) return;
            const { sheets, source } = read;
            const title = file.name.replace(/\.ifc$/i, "");
            const date = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
            const doc = await elecPdf(sheets, {
              title,
              date,
              style,
              rooms,
              blankWalls,
              lengths,
              piecesOf: (id) => source.pieces(id) as Iterable<Piece> | undefined, // with their colours
              progress: (done, all) => say(`Drawing room ${done + 1} of ${all}…`),
            });
            if (signal.aborted) return;
            const base = title.replace(/[^\w\- ]+/g, "_").trim() || "model";
            doc.save(`${base} - electrical ${style === "flat" ? "drawings" : "perspective"}.pdf`);
            say(`${rooms.size} room${rooms.size === 1 ? "" : "s"} on ${doc.getNumberOfPages()} sheets`);
          } catch (e) {
            console.error("electrical pdf", e);
            say(`Could not make the PDF: ${String(e)}`);
          }
        },
        stats: async () => {
          searchModel ??= readModel(await getText());
          if (signal.aborted) return null;
          return readStats(searchModel, (id) => asBox(scene.getEntityBoundingBox(id)), layerIds.demolished);
        },
        showIds: (ids, isolate) =>
          safe("Show spaces", () => {
            const shown = ids.filter((id) => scene.getEntityBoundingBox(id));
            if (shown.length === 0) return say("Nothing to show");
            showSpacesLayer();
            if (isolate) {
              pushUndo();
              isolatedIds = new Set(shown);
              rebuildHidden();
            }
            selectedIds.clear();
            shown.forEach((id) => selectedIds.add(id));
            hiIds = new Set(shown);
            recompose();
            currentId = shown[0];
            currentBox = unionBox(shown);
            selPivot = currentBox ? centerOf(currentBox) : null;
            setSelection({ id: shown[0], name: `${shown.length} space${shown.length > 1 ? "s" : ""}`, globalId: "", ifcType: "", psets: [] });
            if (currentBox && !sheet.active) {
              camera.setOrbitCenter(selPivot);
              frameBox(currentBox, currentDir(), 2.2);
            }
          }),
        isolate3d: (ids) =>
          safe("Only these in 3D", () => {
            if (!ids) {
              if (isolatedIds) {
                isolatedIds = null;
                rebuildHidden();
              }
              return;
            }
            const shown = ids.filter((id) => scene.getEntityBoundingBox(id));
            showSpacesLayer();
            isolatedIds = new Set(shown); // empty set = nothing matches the filters
            rebuildHidden();
            const box = unionBox(shown);
            if (box && !sheet.active) {
              camera.setOrbitCenter(centerOf(box));
              frameBox(box, currentDir(), 2.2);
            }
          }),
        zoneColors: (m) => {
          zoneBase = m && m.size ? m : null;
          recompose();
          if (zoneBase) showSpacesLayer();
        },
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
          if (m === "walk" || m === "fly") {
            sheet.close();
            camera.setOrbitCenter(null);
          }
          openables.closeAll(); // before the walker reads the model again
          walker.reset(m);
          anim = null;
          moveX = 0;
          moveY = 0;
          moveV = 0;
          heldFor = 0;
          zoomRate = 0;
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
          if (typing(e.target)) return;
          const k = e.key.toLowerCase();

          // Undo / redo
          if ((e.ctrlKey || e.metaKey) && !e.altKey) {
            if (e.code === "KeyZ") {
              e.preventDefault();
              if (e.shiftKey) apiRef.current?.redo();
              else apiRef.current?.undo();
            } else if (e.code === "KeyY") {
              e.preventDefault();
              apiRef.current?.redo();
            }
            return;
          }
          // Alt+H = show all
          if (e.altKey && e.code === "KeyH") {
            e.preventDefault();
            apiRef.current?.showAll();
            return;
          }
          if (e.ctrlKey || e.metaKey || e.altKey) return;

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
          else if (k === "1") apiRef.current?.fitAll();
          else if (k === "f") apiRef.current?.focus();
          else if (k === "h" && e.shiftKey)
            apiRef.current?.isolate(); // hide everything else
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

      // ---- Own orbit (used inside drawings): pivots on the selection, else on the model ----
      const ORBIT_RAD = 0.005; // radians per pixel
      const ownOrbit = (dx: number, dy: number) => {
        const s = snap();
        if (!s.p || !s.t) return;
        if (!dragPivot) {
          dragPivot =
            selPivot ??
            (b0
              ? {
                  x: clamp(s.t.x, b0.min.x, b0.max.x),
                  y: clamp(s.t.y, b0.min.y, b0.max.y),
                  z: clamp(s.t.z, b0.min.z, b0.max.z),
                }
              : s.t);
        }
        const pv = dragPivot;
        const off = sub(s.p, pv);
        const r = Math.max(len(off), 0.05);
        const yaw = Math.atan2(off.x, off.z) - dx * ORBIT_RAD; // drag right = rotate right
        const pitch = clamp(
          Math.asin(clamp(off.y / r, -1, 1)) + dy * ORBIT_RAD,
          -1.5,
          1.5,
        );
        camera.setUp(0, 1, 0);
        applyPose(
          add(pv, {
            x: r * Math.sin(yaw) * Math.cos(pitch),
            y: r * Math.sin(pitch),
            z: r * Math.cos(yaw) * Math.cos(pitch),
          }),
          pv,
        );
      };

      // ---- Pointer handling ----
      // 1 pointer: orbit / pan / look depending on mode. 2 pointers: pinch zoom + pan.
      const pointers = new Map<number, { x: number; y: number }>();
      let wantPan = false;
      let moved = 0;
      let lastDist = 0;
      let lastCenter = { x: 0, y: 0 };
      let lastTapT = 0;
      let lastTapId = -1; // -1 = last tap was on empty space
      let lastOpenable: number | null = null; // drawer or shutter of the last tap
      let tapTimer: ReturnType<typeof setTimeout> | undefined;
      signal.addEventListener("abort", () => clearTimeout(tapTimer));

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
          setPanel((p) =>
            p === "info" || p === "section" || p === "search" ? p : null,
          );
          canvas.setPointerCapture(e.pointerId);
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.size === 1) {
            // a drawing is locked: one finger pans
            wantPan =
              sheet.locked ||
              e.button !== 0 ||
              e.shiftKey ||
              modeRef.current === "pan";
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
            else if (modeRef.current === "orbit")
              sheet.active
                ? ownOrbit(dx, dy)
                : camera.orbit(dx * ORBIT_GAIN, dy * ORBIT_GAIN);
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
        if (pointers.size === 1)
          wantPan = sheet.locked || modeRef.current === "pan";
      };
      canvas.addEventListener("pointerup", endPointer, { signal });
      canvas.addEventListener("pointercancel", endPointer, { signal });

      canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          anim = null;
          const r = canvas.getBoundingClientRect();
          // Normalise line/page scrolling to pixels, then scale down and cap.
          const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
          const d = clamp(e.deltaY * unit * WHEEL_GAIN, -WHEEL_MAX, WHEEL_MAX);
          zoomBy(d, e.clientX - r.left, e.clientY - r.top);
        },
        { signal, passive: false },
      );
      canvas.addEventListener("contextmenu", (e) => e.preventDefault(), {
        signal,
      });

      const selectObject = (id: number) => {
        selectedIds.clear();
        selectedIds.add(id);
        currentId = id;
        currentBox = asBox(scene.getEntityBoundingBox(id));
        if (
          !sheet.active &&
          (modeRef.current === "orbit" || modeRef.current === "pan")
        ) {
          camera.setOrbitCenter(currentBox ? centerOf(currentBox) : null);
        }

        setSelection({
          id,
          name: store.entities.getName(id) || `#${id}`,
          globalId: store.entities.getGlobalId(id),
          ifcType: typeNameOf(store, id),
          psets: extractPropertiesOnDemand(store, id),
        });
        setPanel("info");
      };

      canvas.addEventListener(
        "click",
        async (e) => {
          if (moved > 6) return; // was a drag or pinch
          const r = canvas.getBoundingClientRect();
          if (measure.active) {
            measure.tap(e.clientX - r.left, e.clientY - r.top);
            return;
          }
          const tapT = performance.now();
          const isDouble = tapT - lastTapT < DOUBLE_TAP_MS;
          lastTapT = tapT;

          const hit = await renderer.pick(
            e.clientX - r.left,
            e.clientY - r.top,
            sheet.visible(hiddenIds, isolatedIds),
          );
          if (signal.aborted) return;

          // Walk and Fly: double-tap a drawer or shutter to open or close it. Selecting waits
          // until a second tap can no longer come, so the info panel doesn't flash up.
          clearTimeout(tapTimer);
          const walkingNow = modeRef.current === "walk" || modeRef.current === "fly";
          const openable = hit && walkingNow ? openables.keyOf(hit.expressId) : null;
          const sameOpenable = isDouble && openable !== null && openable === lastOpenable;
          lastOpenable = sameOpenable ? null : openable;
          if (hit && openable !== null) {
            lastTapId = hit.expressId;
            if (sameOpenable) openables.toggleAt(hit.expressId);
            else tapTimer = setTimeout(() => selectObject(hit.expressId), DOUBLE_TAP_MS);
            return;
          }

          if (!hit) {
            // double-tap empty space = home view, but not inside a drawing
            if (isDouble && lastTapId === -1 && !sheet.active)
              apiRef.current?.home();
            lastTapId = -1;
            return clearSelection();
          }

          const again = isDouble && lastTapId === hit.expressId;
          lastTapId = hit.expressId;

          selectObject(hit.expressId);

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
      setExplain(EXPLAIN_OFF);
      setElec(ELEC_DEFAULT);
      setElecData(null);
      setElecAny(false);
      cancelAnimationFrame(frame);
      clearInterval(creep);
      clearInterval(clock);
      clearTimeout(toastTimer);
      clearTimeout(hintTimer);
      observer?.disconnect();
      canvas.remove();
    };
  }, [file, updateSection, setIfcSite, sunRef]);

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
    history,
    explain,
    elec,
    elecAny,
    elecData,
    updateElec,
    updateSection,
    ...sunUi,
  };
}
