import type { Renderer } from "@ifc-lite/renderer";
import { mix } from "./ifc-utils";
import type { Box, SectionState, V3 } from "./ifc-utils";

type Hit = { p: V3; kind: string };
type Line = { a: Hit; b: Hit };
type ViewState = {
  hiddenIds: Set<number>;
  isolatedIds: Set<number> | null;
  section: SectionState;
  bounds: Box | null;
};

// Axis names follow IFC (Z up). The renderer is Y up: IFC X = x, IFC Y = z, IFC Z = y.
// Each mode lists which renderer components [x, y, z] the second point may move along.
const MODES = [
  { label: "Free", keep: [1, 1, 1] },
  { label: "X", keep: [1, 0, 0] },
  { label: "Y", keep: [0, 0, 1] },
  { label: "Z", keep: [0, 1, 0] },
  { label: "XY", keep: [1, 0, 1] },
  { label: "XZ", keep: [1, 1, 0] },
  { label: "YZ", keep: [0, 1, 1] },
];

const SNAP_PX = 18;
const COLOR = "#e11d48";

const metres = (m: number) => (m < 1 ? `${Math.round(m * 1000)} mm` : `${m.toFixed(3)} m`);
const feetInches = (m: number) => {
  const inches = Math.round((m / 0.0254) * 8) / 8; // nearest 1/8"
  return `${Math.floor(inches / 12)}'-${+(inches % 12).toFixed(3)}"`;
};

export function createMeasure(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  view: () => ViewState,
  signal: AbortSignal,
) {
  let active = false;
  let imperial = false;
  let start: Hit | null = null;
  let hover: Hit | null = null;
  const lines: Line[] = [];
  let drawn = "";
  let mode = 0;
  let showBox = false;
  let hoverFrame = 0;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4";

  const bar = document.createElement("div");
  bar.className = "ifc-glass ifc-mbar";
  const button = (label: string, onClick: () => void) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "ifc-act";
    el.style.padding = "0 10px";
    el.textContent = label;
    el.onclick = onClick;
    bar.appendChild(el);
    return el;
  };

  // One button opens the tool strip, so it stays out of the way until needed.
  const tools = button("🧰 Tools", () => {
    tools.classList.toggle("on", bar.classList.toggle("open"));
  });
  tools.classList.add("ifc-tools");
  const toggle = button("📏 Measure", () => setActive(!active));
  toggle.classList.add("ifc-measure");
  const axis = button("Axis: Free", () => {
    mode = (mode + 1) % MODES.length;
    axis.textContent = `Axis: ${MODES[mode].label}`;
    start = null;
  });
  const unit = button("m", () => {
    imperial = !imperial;
    unit.textContent = imperial ? "ft-in" : "m";
  });
  const undo = button("Undo", () => undoLast());
  const clear = button("Clear", () => {
    lines.length = 0;
    start = null;
  });
  const boxBtn = button("Show box", () => {
    showBox = !showBox;
    boxBtn.classList.toggle("on", showBox);
  });

  function setActive(on: boolean) {
    active = on;
    start = null;
    hover = null;
    toggle.classList.toggle("on", on);
    for (const b of [axis, unit, undo, clear]) b.style.display = on ? "" : "none";
    canvas.style.cursor = on ? "crosshair" : "";
  }
  function undoLast() {
    if (start) start = null;
    else lines.pop();
  }

  // Exact surface point under the pointer, snapped to a corner or edge when one is close.
  function cast(x: number, y: number): Hit | null {
    const { hiddenIds, isolatedIds } = view();
    const r = renderer.raycastScene(x, y, {
      hiddenIds,
      isolatedIds,
      snapOptions: {
        snapToVertices: true,
        snapToEdges: true,
        snapToFaces: true,
        screenSnapRadius: SNAP_PX,
      },
    });
    if (!r) return null;
    return r.snap
      ? { p: { ...r.snap.position }, kind: r.snap.type }
      : { p: { ...r.intersection.point }, kind: "face" };
  }

  const project = (p: V3) =>
    renderer.getCamera().projectToScreen(p, canvas.clientWidth, canvas.clientHeight);

  // Square = corner, triangle = edge, circle = face.
  function marker(h: Hit) {
    const s = project(h.p);
    if (!s) return "";
    const style = `fill="#fff" stroke="${COLOR}" stroke-width="2"`;
    if (h.kind === "vertex") return `<rect x="${s.x - 5}" y="${s.y - 5}" width="10" height="10" ${style}/>`;
    if (h.kind === "edge")
      return `<path d="M${s.x} ${s.y - 6}L${s.x + 6} ${s.y + 5}H${s.x - 6}Z" ${style}/>`;
    return `<circle cx="${s.x}" cy="${s.y}" r="4.5" ${style}/>`;
  }

  function segment(a: Hit, b: Hit, preview: boolean) {
    const s = project(a.p);
    const e = project(b.p);
    if (!s || !e) return "";
    const fmt = imperial ? feetInches : metres;
    const dx = b.p.x - a.p.x;
    const dy = b.p.y - a.p.y; // renderer is Y-up
    const dz = b.p.z - a.p.z;
    const x = (s.x + e.x) / 2;
    const y = (s.y + e.y) / 2;
    const text = (t: string, ty: number, size: number) =>
      `<text x="${x}" y="${ty}" text-anchor="middle" font-size="${size}" font-weight="700" fill="#111" stroke="#fff" stroke-width="4" paint-order="stroke">${t.replace(/"/g, "&quot;")}</text>`;
    return (
      `<line x1="${s.x}" y1="${s.y}" x2="${e.x}" y2="${e.y}" stroke="${COLOR}" stroke-width="2" ${preview ? 'stroke-dasharray="6 4"' : ""}/>` +
      text(fmt(Math.hypot(dx, dy, dz)), y - 8, 14) +
      text(`H ${fmt(Math.hypot(dx, dz))}  V ${fmt(Math.abs(dy))}`, y + 8, 11) +
      marker(a) +
      marker(b)
    );
  }

  // Lock the second point to the chosen axis or plane, measured from the first.
  function constrain(a: Hit, b: Hit): Hit {
    const k = MODES[mode].keep;
    const p = {
      x: k[0] ? b.p.x : a.p.x,
      y: k[1] ? b.p.y : a.p.y,
      z: k[2] ? b.p.z : a.p.z,
    };
    return { p, kind: b.kind };
  }

  // Translucent box at the section box limits (the whole model if they are untouched).
  function sectionBox() {
    const { bounds: m, section } = view();
    if (!showBox || !m) return "";
    // corner i: bit 0 = x, bit 1 = y, bit 2 = z
    const c = Array.from({ length: 8 }, (_, i) =>
      project({
        x: mix(m.min.x, m.max.x, i & 1 ? section.hi[0] : section.lo[0]),
        y: mix(m.min.y, m.max.y, i & 2 ? section.hi[1] : section.lo[1]),
        z: mix(m.min.z, m.max.z, i & 4 ? section.hi[2] : section.lo[2]),
      }),
    );
    const faces = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]];
    return faces
      .map((f) => {
        const pts = f.map((i) => c[i]);
        if (pts.some((p) => !p)) return ""; // a corner is behind the camera
        return `<polygon points="${pts.map((p) => `${p!.x},${p!.y}`).join(" ")}" fill="#6366f1" fill-opacity="0.07" stroke="#4f46e5" stroke-width="1.5"/>`;
      })
      .join("");
  }

  // Called every frame so the lines follow the camera.
  function update() {
    let out = sectionBox() + lines.map((l) => segment(l.a, l.b, false)).join("");
    if (start) out += hover ? segment(start, constrain(start, hover), true) : marker(start);
    else if (hover) out += marker(hover);
    if (out !== drawn) svg.innerHTML = drawn = out;
  }

  function tap(x: number, y: number) {
    const h = cast(x, y);
    hover = null;
    if (!h) return;
    if (!start) start = h;
    else {
      lines.push({ a: start, b: constrain(start, h) });
      start = null;
    }
  }

  // Mouse-only live preview (touch screens have no hover).
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (!active || e.pointerType !== "mouse" || e.buttons !== 0) return;
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      cancelAnimationFrame(hoverFrame);
      hoverFrame = requestAnimationFrame(() => (hover = cast(x, y)));
    },
    { signal },
  );

  window.addEventListener(
    "keydown",
    (e) => {
      if (!active) return;
      if (e.key === "Escape") {
        if (start) start = null;
        else setActive(false);
      } else if (e.key === "Backspace") undoLast();
    },
    { signal },
  );

  signal.addEventListener("abort", () => {
    cancelAnimationFrame(hoverFrame);
    svg.remove();
    bar.remove();
  });

  host.append(svg, bar);
  setActive(false);

  return {
    get active() {
      return active;
    },
    tap,
    update,
  };
}