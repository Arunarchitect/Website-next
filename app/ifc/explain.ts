// Explain: labels for the objects in view, one by one.
// Identify: a label for the object at the crosshair (or under the mouse).
// Builds its own DOM, like measure.ts. Call update() every frame, after the render.
import type { Renderer } from "@ifc-lite/renderer";
import { clamp } from "./ifc-utils";
import type { V3 } from "./ifc-utils";
import { createVoice, speechFor } from "./voice";

// ---------- Tuning ----------
const MAX_LABELS = 10; // objects in one explanation
const MAX_PER_KIND = 2; // so walls and slabs don't fill the list
const REACH = 12; // metres; objects further away are left out
const STEP_MS = 1200; // time between labels
const VOICE_GAP_MS = 450; // pause after a label has been read aloud
const GRID_STEP = 34; // px between the sample rays of a scan
const SCAN_BUDGET_MS = 8; // time a scan may use per frame
const IDENTIFY_MS = 160; // time between identify checks
const EDGE = { top: 60, bottom: 90, side: 8 }; // px kept clear of cards (bottom: at least)
const GAP = 6; // px between cards
// On-screen controls that cards must not cover.
const CONTROLS = ".ifc-joy, .ifc-vert, .ifc-jump, .ifc-through, .ifc-zoom, .ifc-mbar, .ifc-exbar, .ifc-selbar, .ifc-status, .ifc-menus, .ifc-pop, .ifc-secbar, .ifc-sheet";

// ---------- Types ----------
export type LabelInfo = {
  title: string; // "W_1.55x1.3_2P_SL"
  kind: string; // "Window"
  rows: [string, string][]; // extra lines, e.g. ["Size", "1.55 x 1.50 m"]
};
export type ExplainPhase = "off" | "scanning" | "playing" | "paused" | "done";
export type ExplainState = {
  phase: ExplainPhase;
  shown: number;
  total: number;
  identify: boolean;
  voice: boolean; // speaker on
  canSpeak: boolean; // the browser has speech
};
export const EXPLAIN_OFF: ExplainState = {
  phase: "off",
  shown: 0,
  total: 0,
  identify: false,
  voice: false,
  canSpeak: false,
};

type Deps = {
  view: () => { hiddenIds: Set<number>; isolatedIds: Set<number> | null };
  describe: (id: number) => LabelInfo;
  highlight: (id: number | null) => void; // object being explained
  onChange: (s: ExplainState) => void;
  say: (msg: string) => void;
};
type Hit = { id: number; p: V3; dist: number };
type Sample = Hit & { x: number; y: number };
type Item = { id: number; at: V3; info: LabelInfo; count: number };
type Label = { at: V3; card: HTMLElement; dot: HTMLElement; line: SVGLineElement; spot: number };
type Rect = { x: number; y: number; w: number; h: number };

const NS = "http://www.w3.org/2000/svg";

// Where a card may sit around its dot: direction, then distance in px. The first free one wins.
const SPOTS: [number, number, number][] = [44, 84, 130].flatMap((d) =>
  [
    [1, -1],
    [-1, -1],
    [1, 1],
    [-1, 1],
    [0, -1],
    [0, 1],
  ].map(([sx, sy]) => [sx, sy, d] as [number, number, number]),
);

// Turns the scan's samples into a short list, ordered left to right.
export function chooseItems(samples: Sample[], describe: (id: number) => LabelInfo): Item[] {
  const byId = new Map<number, Sample[]>();
  for (const s of samples) {
    const list = byId.get(s.id);
    if (list) list.push(s);
    else byId.set(s.id, [s]);
  }

  // Same type = one label with a count, placed on the most visible one.
  type Group = { info: LabelInfo; ids: number; score: number; best: Sample[]; bestScore: number };
  const groups = new Map<string, Group>();
  for (const [id, list] of byId) {
    const info = describe(id);
    const near = Math.min(...list.map((s) => s.dist));
    const score = Math.sqrt(list.length) / (1 + near / 5); // big on screen and close by
    const key = `${info.kind}|${info.title}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { info, ids: 1, score, best: list, bestScore: score });
    else {
      g.ids++;
      g.score = Math.max(g.score, score);
      if (score > g.bestScore) {
        g.best = list;
        g.bestScore = score;
      }
    }
  }

  const perKind = new Map<string, number>();
  return [...groups.values()]
    .sort((a, b) => b.score - a.score)
    .filter((g) => {
      const n = perKind.get(g.info.kind) ?? 0;
      perKind.set(g.info.kind, n + 1);
      return n < MAX_PER_KIND;
    })
    .slice(0, MAX_LABELS)
    .map((g) => {
      // The sample nearest the middle of the visible part, so the dot is always on the surface.
      const cx = g.best.reduce((n, s) => n + s.x, 0) / g.best.length;
      const cy = g.best.reduce((n, s) => n + s.y, 0) / g.best.length;
      const off = (s: Sample) => Math.hypot(s.x - cx, s.y - cy);
      const mid = g.best.reduce((a, b) => (off(b) < off(a) ? b : a));
      return { x: mid.x, item: { id: mid.id, at: mid.p, info: g.info, count: g.ids } };
    })
    .sort((a, b) => a.x - b.x)
    .map((g) => g.item);
}

export function createExplain(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  deps: Deps,
  signal: AbortSignal,
) {
  const camera = renderer.getCamera();
  const voice = createVoice(signal);

  // ---------- DOM ----------
  const layer = document.createElement("div");
  layer.className = "ifc-explain";
  layer.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:4";
  const svg = document.createElementNS(NS, "svg");
  svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  const cross = document.createElement("div");
  cross.className = "ifc-cross";
  cross.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:none";
  layer.append(svg, cross);
  host.appendChild(layer);
  signal.addEventListener("abort", () => layer.remove());

  // ---------- State ----------
  let phase: ExplainPhase = "off";
  let identify = false;
  let items: Item[] = [];
  let labels: Label[] = []; // one per shown item
  let nextAt = 0;
  let reading = false; // the newest label is being read aloud
  let cutOff = false; // paused in the middle of reading
  let scan: { points: [number, number][]; i: number; samples: Sample[] } | null = null;

  let pointLabel: Label | null = null; // identify
  let pointId = -1;
  let candidate = -1;
  let checkAt = 0;
  let mouse: { x: number; y: number } | null = null;
  let layoutKey = "";

  const report = () => deps.onChange({
      phase,
      shown: labels.length,
      total: items.length,
      identify,
      voice: voice.on,
      canSpeak: voice.available,
    });

  // ---------- Labels ----------
  function makeLabel(at: V3, info: LabelInfo, count: number): Label {
    const card = document.createElement("div");
    card.className = "ifc-lbl ifc-glass";
    card.style.cssText = "position:absolute;left:0;top:0";
    const add = (cls: string, text: string, to: HTMLElement = card) => {
      const el = document.createElement("div");
      el.className = cls;
      el.textContent = text; // never innerHTML: the text comes from the IFC file
      to.appendChild(el);
    };
    add("ifc-lbl-title", count > 1 ? `${info.title} ×${count}` : info.title);
    if (info.kind && info.kind !== info.title) add("ifc-lbl-kind", info.kind);
    for (const [k, v] of info.rows) {
      const row = document.createElement("div");
      row.className = "ifc-lbl-row";
      add("k", k, row);
      add("v", v, row);
      card.appendChild(row);
    }
    const dot = document.createElement("div");
    dot.className = "ifc-lbl-dot";
    dot.style.cssText = "position:absolute;left:0;top:0";
    const line = document.createElementNS(NS, "line");
    line.setAttribute("class", "ifc-lbl-line");
    svg.appendChild(line);
    layer.append(dot, card);
    layoutKey = "";
    return { at, card, dot, line, spot: 0 };
  }
  function dropLabel(l: Label) {
    l.card.remove();
    l.dot.remove();
    l.line.remove();
    layoutKey = "";
  }

  // Keeps dots on their objects and cards apart. Runs only when something changed.
  function layout() {
    const all = pointLabel ? [...labels, pointLabel] : labels;
    if (!all.length) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const p = camera.getPosition();
    const t = camera.getTarget();
    const key = [w, h, all.length, p.x, p.y, p.z, t.x, t.y, t.z, camera.getFOV()].join();
    if (key === layoutKey) return;
    layoutKey = key;

    // Stay above the Explain buttons, wherever the layout puts them.
    const bar = host.parentElement?.querySelector<HTMLElement>(".ifc-exbar");
    const low = bar?.offsetHeight ? Math.max(EDGE.bottom, h - bar.offsetTop + 8) : EDGE.bottom;

    const origin = canvas.getBoundingClientRect();
    const placed: Rect[] = [...(host.parentElement ?? host).querySelectorAll(CONTROLS)].flatMap((el) => {
      const r = el.getBoundingClientRect();
      return r.width ? [{ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height }] : [];
    });
    const free = (r: Rect) =>
      r.x >= EDGE.side &&
      r.y >= EDGE.top &&
      r.x + r.w <= w - EDGE.side &&
      r.y + r.h <= h - low &&
      !placed.some((q) => r.x < q.x + q.w + GAP && r.x + r.w + GAP > q.x && r.y < q.y + q.h + GAP && r.y + r.h + GAP > q.y);

    // Newest first, so the one being explained gets the best place.
    for (let i = all.length - 1; i >= 0; i--) {
      const l = all[i];
      const s = camera.projectToScreen(l.at, w, h);
      const on = !!s && s.x >= 0 && s.y >= 0 && s.x <= w && s.y <= h;
      l.dot.style.display = on ? "" : "none";
      let rect: Rect | null = null;
      if (on) {
        l.dot.style.transform = `translate(${s.x}px,${s.y}px) translate(-50%,-50%)`;
        l.card.style.display = "";
        const cw = l.card.offsetWidth;
        const ch = l.card.offsetHeight;
        const at = (k: number): Rect => {
          const [sx, sy, d] = SPOTS[k];
          const x = sx === 0 ? s.x - cw / 2 : sx > 0 ? s.x + d * 0.6 : s.x - d * 0.6 - cw;
          const y = sy > 0 ? s.y + d * 0.6 : s.y - d * 0.6 - ch;
          return { x, y, w: cw, h: ch };
        };
        // Stay where it was if possible, so cards don't jump while you look around.
        const order = [l.spot, ...SPOTS.keys()];
        const spot = order.find((k) => free(at(k)));
        if (spot !== undefined) {
          l.spot = spot;
          rect = at(spot);
        } else if (i === all.length - 1) {
          // The current one is always shown: take the free place nearest to its dot.
          const gap = (r: Rect) => Math.hypot(r.x + cw / 2 - s.x, r.y + ch / 2 - s.y);
          for (let y = EDGE.top; y + ch <= h - low; y += 16)
            for (let x = EDGE.side; x + cw <= w - EDGE.side; x += 16) {
              const r = { x, y, w: cw, h: ch };
              if ((!rect || gap(r) < gap(rect)) && free(r)) rect = r;
            }
          // No free place at all: just keep it on the screen.
          const r = at(l.spot);
          rect ??= {
            ...r,
            x: clamp(r.x, EDGE.side, Math.max(EDGE.side, w - EDGE.side - cw)),
            y: clamp(r.y, EDGE.top, Math.max(EDGE.top, h - low - ch)),
          };
        }
      }
      l.card.style.display = rect ? "" : "none";
      l.line.style.display = rect ? "" : "none";
      if (!rect || !s) continue;
      placed.push(rect);
      l.card.style.transform = `translate(${Math.round(rect.x)}px,${Math.round(rect.y)}px)`;
      l.line.setAttribute("x1", String(s.x));
      l.line.setAttribute("y1", String(s.y));
      l.line.setAttribute("x2", String(clamp(s.x, rect.x, rect.x + rect.w)));
      l.line.setAttribute("y2", String(clamp(s.y, rect.y, rect.y + rect.h)));
    }
  }

  // ---------- Rays ----------
  function cast(x: number, y: number): Hit | null {
    const { hiddenIds, isolatedIds } = deps.view();
    const hit = renderer.raycastScene(x, y, { hiddenIds, isolatedIds })?.intersection;
    if (!hit) return null;
    const p = { x: hit.point.x, y: hit.point.y, z: hit.point.z };
    const e = camera.getPosition();
    const dist = Math.hypot(p.x - e.x, p.y - e.y, p.z - e.z);
    return dist <= REACH ? { id: hit.expressId, p, dist } : null;
  }

  // ---------- Explain ----------
  function readCurrent() {
    const item = items[labels.length - 1];
    if (!item || !voice.on) return;
    voice.say(speechFor(item.info, item.count));
    reading = true;
  }
  function clearExplain() {
    voice.stop();
    reading = false;
    cutOff = false;
    labels.forEach(dropLabel);
    labels = [];
    items = [];
    scan = null;
    deps.highlight(null);
  }
  function close() {
    if (phase === "off") return;
    clearExplain();
    phase = "off";
    report();
  }
  function play() {
    voice.prime();
    if (phase === "paused") {
      phase = "playing";
      nextAt = performance.now();
      if (cutOff) readCurrent(); // say it again from the start
      cutOff = false;
      return report();
    }
    if (phase === "scanning" || phase === "playing") return;
    clearExplain();
    clearPoint();
    const points: [number, number][] = [];
    for (let y = GRID_STEP / 2; y < canvas.clientHeight; y += GRID_STEP)
      for (let x = GRID_STEP / 2; x < canvas.clientWidth; x += GRID_STEP) points.push([x, y]);
    scan = { points, i: 0, samples: [] };
    phase = "scanning";
    report();
  }
  function pause() {
    if (phase !== "playing") return;
    phase = "paused";
    cutOff = voice.busy;
    voice.stop();
    reading = false;
    report();
  }
  function showNext() {
    const item = items[labels.length];
    if (!item) return;
    labels.forEach((l) => l.card.classList.add("small")); // earlier ones keep only their title
    labels.push(makeLabel(item.at, item.info, item.count));
    deps.highlight(item.id);
    nextAt = performance.now() + STEP_MS;
    cutOff = false;
    // While paused, Next reads its label too; Continue then goes on from there.
    readCurrent();
    if (labels.length === items.length) phase = "done";
    report();
  }
  function next() {
    if (phase === "playing" || phase === "paused") showNext();
  }
  function replay() {
    if (!items.length) return;
    labels.forEach(dropLabel);
    labels = [];
    phase = "playing";
    showNext();
  }
  function stepScan() {
    if (!scan) return;
    const until = performance.now() + SCAN_BUDGET_MS;
    while (scan.i < scan.points.length && performance.now() < until) {
      const [x, y] = scan.points[scan.i++];
      const hit = cast(x, y);
      if (hit) scan.samples.push({ ...hit, x, y });
    }
    if (scan.i < scan.points.length) return;
    items = chooseItems(scan.samples, deps.describe);
    scan = null;
    if (!items.length) {
      phase = "off";
      report();
      return deps.say("Nothing close enough to explain here");
    }
    phase = "playing";
    showNext();
  }

  // ---------- Identify ----------
  function clearPoint() {
    if (pointLabel) {
      dropLabel(pointLabel);
      voice.stop();
    }
    pointLabel = null;
    pointId = -1;
    candidate = -1;
  }
  function setIdentify(on: boolean) {
    if (on === identify) return;
    if (on) voice.prime();
    identify = on;
    if (!on) clearPoint();
    report();
  }
  function stepIdentify(now: number) {
    if (now < checkAt) return;
    checkAt = now + IDENTIFY_MS;
    const x = mouse ? mouse.x : canvas.clientWidth / 2;
    const y = mouse ? mouse.y : canvas.clientHeight / 2;
    const hit = cast(x, y);
    const id = hit ? hit.id : -1;
    // Two checks in a row must agree, so labels don't flash past while you turn.
    const steady = id === candidate;
    candidate = id;
    if (!steady || id === pointId) return;
    if (pointLabel) dropLabel(pointLabel);
    pointLabel = hit ? makeLabel(hit.p, deps.describe(hit.id), 1) : null;
    pointId = id;
    // Name only: the target changes often while you look around.
    if (hit) voice.say(speechFor(deps.describe(hit.id), 1, true));
    else voice.stop();
  }

  // ---------- Speaker ----------
  function setVoice(on: boolean) {
    voice.set(on);
    reading = false;
    cutOff = false;
    if (phase === "playing") {
      if (on) readCurrent();
      else nextAt = performance.now() + STEP_MS;
    } else voice.prime();
    report();
  }

  // A resting mouse points; touch and dragging use the crosshair in the middle.
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse" || e.buttons) {
        mouse = null;
        return;
      }
      const r = canvas.getBoundingClientRect();
      mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    },
    { signal },
  );
  canvas.addEventListener("pointerleave", () => (mouse = null), { signal });

  report(); // tells the UI whether the browser can speak

  return {
    setVoice,
    play, // also resumes
    pause,
    next,
    replay,
    close,
    setIdentify,
    // Call every frame. `enabled` = Walk or Fly is on, `moving` = the stick or a move key is held.
    update(enabled: boolean, moving: boolean) {
      if (!enabled || moving) close();
      const pointing = enabled && identify && phase === "off";
      cross.style.display = pointing && !mouse ? "" : "none";
      if (!pointing && pointLabel) clearPoint();
      const now = performance.now();
      try {
        if (phase === "scanning") stepScan();
        else if (phase === "playing") {
          if (reading && !voice.busy) {
            reading = false;
            nextAt = Math.max(nextAt, now + VOICE_GAP_MS);
          }
          if (!reading && now >= nextAt) showNext();
        }
        else if (pointing) stepIdentify(now);
      } catch (e) {
        console.error("explain", e);
        close();
        setIdentify(false);
        deps.say("Could not read the objects in view");
      }
      layout();
    },
  };
}
