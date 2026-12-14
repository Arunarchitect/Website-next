// Bonsai drawing view: ortho/perspective camera, view-box clipping, cut hatch, Include/Exclude, SVG/PDF export.
import type { Renderer, RenderOptions, SectionPlane } from "@ifc-lite/renderer";

import { createAnnotations } from "./annotations";
import { buildSheet, download, toPdf, toSvg } from "./export";
import type { Sheet } from "./export";

export type N3 = [number, number, number];
export type Frame = { o: N3; x: N3; y: N3; z: N3 };
type Ent = { type: string; args: string };
export type View = {
  p: N3;
  x: N3;
  y: N3;
  z: N3;
  w: number;
  h: number;
  depth: number;
  box: boolean;
};

// Extra methods the runtime camera exposes but the renderer typings omit.
type CameraExtras = {
  getPosition: () => { x: number; y: number; z: number } | undefined;
  getTarget: () => { x: number; y: number; z: number } | undefined;
  getUp: () => { x: number; y: number; z: number } | undefined;
  getOrthoSize?: () => number | undefined;
  setPosition: (x: number, y: number, z: number) => void;
  setTarget: (x: number, y: number, z: number) => void;
  setUp: (x: number, y: number, z: number) => void;
  setOrthoSize: (size: number) => void;
};

export const add = (a: N3, b: N3): N3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
export const mul = (a: N3, s: number): N3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: N3, b: N3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: N3): N3 => mul(a, 1 / (Math.hypot(...a) || 1));
const cross = (a: N3, b: N3): N3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const toScene = (a: N3): N3 => [a[0], a[2], -a[1]]; // IFC Z-up to renderer Y-up

// ---- Minimal STEP reading ----
function split(s: string) {
  const out: string[] = [];
  let depth = 0,
    start = 0,
    quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") quoted = !quoted;
    else if (quoted) continue;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      out.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(s.slice(start).trim());
  return out;
}
export const list = (s: string) => split(s.slice(1, -1));
export const ref = (s?: string) =>
  s?.startsWith("#") ? Number(s.slice(1)) : -1;

function readModel(text: string) {
  const ents = new Map<number, Ent>();
  const re = /#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*?)\)\s*;\s*(?=#|ENDSEC)/g;
  for (let m; (m = re.exec(text)); )
    ents.set(Number(m[1]), { type: m[2], args: m[3] });

  let unit = 1;
  const all = [...ents.values()];
  const conv = all.find(
    (e) =>
      e.type === "IFCCONVERSIONBASEDUNIT" && e.args.includes(".LENGTHUNIT."),
  );
  const si = all.find(
    (e) => e.type === "IFCSIUNIT" && e.args.includes(".LENGTHUNIT."),
  );
  if (conv) unit = /'INCH'/i.test(conv.args) ? 0.0254 : 0.3048;
  else if (si)
    unit = si.args.includes(".MILLI.")
      ? 0.001
      : si.args.includes(".CENTI.")
        ? 0.01
        : 1;

  // Plane angle unit: circle trims are given in it (Bonsai writes degrees).
  const degrees = all.find(
    (e) =>
      e.type === "IFCCONVERSIONBASEDUNIT" &&
      e.args.includes(".PLANEANGLEUNIT."),
  );
  const angle = degrees && /'DEGREE'/i.test(degrees.args) ? Math.PI / 180 : 1;
  return { ents, unit, angle };
}
export type Model = ReturnType<typeof readModel>;

export const argsOf = (m: Model, id: number) =>
  split(m.ents.get(id)?.args ?? "");
export const vec = (m: Model, id: number, fallback: N3): N3 => {
  if (!m.ents.has(id)) return fallback;
  const v = list(argsOf(m, id)[0]).map(Number);
  return [v[0] || 0, v[1] || 0, v[2] || 0];
};

// IfcAxis2Placement3D (Location, Axis, RefDirection) or IfcAxis2Placement2D (Location, RefDirection).
export function axisPlacement(m: Model, id: number): Frame {
  const a = argsOf(m, id);
  if (m.ents.get(id)?.type === "IFCAXIS2PLACEMENT2D") {
    const x = norm(vec(m, ref(a[1]), [1, 0, 0]));
    return {
      o: vec(m, ref(a[0]), [0, 0, 0]),
      x,
      y: [-x[1], x[0], 0],
      z: [0, 0, 1],
    };
  }
  const z = norm(vec(m, ref(a[1]), [0, 0, 1]));
  const rx = vec(m, ref(a[2]), [1, 0, 0]);
  const x = norm(add(rx, mul(z, -dot(rx, z))));
  return { o: vec(m, ref(a[0]), [0, 0, 0]), x, y: cross(z, x), z };
}

export function worldPlacement(m: Model, id: number): Frame {
  const a = argsOf(m, id); // IfcLocalPlacement
  const local = axisPlacement(m, ref(a[1]));
  if (!m.ents.has(ref(a[0]))) return local;
  const p = worldPlacement(m, ref(a[0]));
  const rot = (v: N3) =>
    add(add(mul(p.x, v[0]), mul(p.y, v[1])), mul(p.z, v[2]));
  return {
    o: add(p.o, rot(local.o)),
    x: rot(local.x),
    y: rot(local.y),
    z: rot(local.z),
  };
}

// Camera of one drawing, in scene metres.
function readView(m: Model, id: number, shift: N3): View | null {
  const a = argsOf(m, id);
  const shape = argsOf(m, ref(a[6]));
  if (!shape[2]) return null;
  for (const rep of list(shape[2])) {
    const items = argsOf(m, ref(rep))[3];
    if (!items) continue;
    for (const item of list(items)) {
      if (m.ents.get(ref(item))?.type !== "IFCCSGSOLID") continue;
      const solidId = ref(argsOf(m, ref(item))[0]);
      const type = m.ents.get(solidId)?.type;
      if (type !== "IFCBLOCK" && type !== "IFCRECTANGULARPYRAMID") continue;
      const s = argsOf(m, solidId);
      const [w, h, d] = [Number(s[1]), Number(s[2]), Number(s[3])];
      const at = axisPlacement(m, ref(s[0])).o;
      const cam = worldPlacement(m, ref(a[5]));
      const origin = add(
        cam.o,
        add(
          add(mul(cam.x, at[0] + w / 2), mul(cam.y, at[1] + h / 2)),
          mul(cam.z, at[2] + d),
        ),
      );
      const u = m.unit;
      return {
        p: add(toScene(mul(origin, u)), mul(toScene(shift), -1)),
        x: norm(toScene(cam.x)),
        y: norm(toScene(cam.y)),
        z: norm(toScene(cam.z)),
        w: w * u,
        h: h * u,
        depth: d * u,
        box: type === "IFCBLOCK",
      };
    }
  }
  return null;
}

// Bonsai selector: supports class names and GlobalId lists. Groups with other filters are skipped.
function select(m: Model, query: string) {
  const ids = new Set<number>();
  const classes = new Set<string>();
  const guids = new Set<string>();
  for (const group of query.split("+")) {
    const terms = group
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    if (terms.every((t) => /^[0-9A-Za-z_$]{22}$/.test(t)))
      terms.forEach((t) => guids.add(t));
    else if (terms.length === 1 && /^Ifc\w+$/.test(terms[0])) {
      const c = terms[0].toUpperCase();
      classes.add(c).add(`${c}STANDARDCASE`);
    }
  }
  m.ents.forEach((e, id) => {
    if (
      classes.has(e.type) ||
      (guids.size && e.args[0] === "'" && guids.has(e.args.slice(1, 23)))
    )
      ids.add(id);
  });
  return ids;
}

export function createDrawingView(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  getText: () => Promise<string>,
  shift: { x: number; y: number; z: number },
  say: (msg: string) => void,
  signal: AbortSignal,
) {
  const camera = renderer.getCamera();
  let model: Model | null = null;
  let view: View | null = null;
  let include: Set<number> | null = null;
  let exclude = new Set<number>();
  let ortho = true;
  let style: "hatch" | "solid" | "outline" = "hatch";
  let scaleDen = 100;
  let drawingName = "drawing";
  let free = false; // false: locked plan (pan/zoom only), true: free orbit
  let withModel = true; // print the 3D cut (raster) under the vector layer
  let busy = false;
  let pending: ((url: string) => void) | null = null;

  const notes = createAnnotations(host, canvas, camera, signal);

  const bar = document.createElement("div");
  bar.style.cssText =
    "position:absolute;top:56px;left:50%;transform:translateX(-50%);z-index:20;display:none;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw";
  const button = (onClick: () => void) => {
    const b = document.createElement("button");
    b.style.cssText =
      "padding:7px 12px;border:1px solid #c5ced6;border-radius:6px;background:#fff;color:#14212b;font:13px system-ui;white-space:nowrap";
    b.addEventListener("click", onClick, { signal });
    bar.appendChild(b);
    return b;
  };
  // Plan: back to the orthographic plan, locked
  button(() => {
    if (!view) return;
    free = false;
    ortho = view.box;
    place();
  }).textContent = "Plan";
  const projBtn = button(() => {
    if (!view) return;
    ortho = !ortho;
    if (free) switchProjection();
    else place();
  });
  const orbitBtn = button(() => {
    free = !free;
    if (free && view) {
      const c = camera as unknown as CameraExtras;
      const pos = c.getPosition();
      const tgt = c.getTarget();
      if (pos && tgt) {
        const d = Math.hypot(pos.x - tgt.x, pos.y - tgt.y, pos.z - tgt.z);
        const a = 0.45; // radians
        const np = add(
          add(mul(view.z, Math.cos(a) * d), mul(view.y, -Math.sin(a) * d)),
          [tgt.x, tgt.y, tgt.z] as N3,
        );
        c.setPosition(...np);
      }
    }
    label();
  });
  const cutBtn = button(() => {
    style =
      style === "hatch" ? "solid" : style === "solid" ? "outline" : "hatch";
    label();
  });
  const noteBtn = button(() => {
    noteBtn.textContent = `Notes: ${notes.toggle() ? "on" : "off"}`;
  });
  noteBtn.textContent = "Notes: on";
  const modelBtn = button(() => {
    withModel = !withModel;
    label();
  });
  button(() => void exportSheet("svg")).textContent = "SVG";
  button(() => void exportSheet("pdf")).textContent = "PDF";
  button(() => close()).textContent = "Exit drawing";
  host.appendChild(bar);
  signal.addEventListener("abort", () => bar.remove());

  const label = () => {
    projBtn.textContent = ortho ? "Orthographic" : "Perspective";
    cutBtn.textContent = `Cut: ${style}`;
    orbitBtn.textContent = `Orbit: ${free ? "on" : "off"}`;
    modelBtn.textContent = `Print model: ${withModel ? "on" : "off"}`;
  };

  const fovRad = () => {
    const f = camera.getFOV();
    return f > 3.2 ? (f * Math.PI) / 180 : f;
  };

  // Switch projection where the camera is, without refitting.
  function switchProjection() {
    const c = camera as unknown as CameraExtras;
    const pos = c.getPosition();
    const tgt = c.getTarget();
    if (ortho && pos && tgt) {
      const dist = Math.hypot(pos.x - tgt.x, pos.y - tgt.y, pos.z - tgt.z);
      c.setOrthoSize(dist * Math.tan(fovRad() / 2));
    }
    camera.setProjectionMode(ortho ? "orthographic" : "perspective");
    label();
  }

  const frames = (n: number) =>
    new Promise<void>((resolve) => {
      const step = () => (n-- <= 0 ? resolve() : requestAnimationFrame(step));
      step();
    });

  // Called by the render loop right after renderer.render(): the only moment a WebGPU canvas can be read.
  function afterRender() {
    if (!pending) return;
    const done = pending;
    pending = null;
    try {
      done(canvas.toDataURL("image/jpeg", 0.95));
    } catch {
      done("");
    }
  }

  // Renders the plan pose at high resolution and returns it placed on the sheet.
  async function snapshot(sheet: Sheet): Promise<Sheet["image"]> {
    const v = view!;
    const c = camera as unknown as CameraExtras;
    const saved = {
      pos: c.getPosition(),
      tgt: c.getTarget(),
      up: c.getUp(),
      mode: camera.getProjectionMode(),
      size: c.getOrthoSize?.(),
      ortho,
    };
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    const k = Math.max(1, Math.min(4, 4096 / Math.max(cw, ch)));
    ortho = true;
    place(); // exact plan pose
    canvas.width = Math.round(cw * k);
    canvas.height = Math.round(ch * k);
    try {
      await frames(3);
      const [pw, ph] = [canvas.width, canvas.height];
      const url = await new Promise<string>((resolve) => {
        pending = resolve;
        setTimeout(() => {
          if (pending === resolve) {
            pending = null;
            resolve("");
          }
        }, 3000);
      });
      if (!url) return undefined;
      const to = (p: N3) =>
        camera.projectToScreen({ x: p[0], y: p[1], z: p[2] }, cw, ch);
      const tl = to(add(add(v.p, mul(v.x, -v.w / 2)), mul(v.y, v.h / 2)));
      const br = to(add(add(v.p, mul(v.x, v.w / 2)), mul(v.y, -v.h / 2)));
      if (!tl || !br) return undefined;
      const kx = sheet.w / (br.x - tl.x);
      const ky = sheet.h / (br.y - tl.y);
      return {
        url,
        px: [pw, ph],
        x: -tl.x * kx,
        y: -tl.y * ky,
        w: cw * kx,
        h: ch * ky,
      };
    } finally {
      canvas.width = cw;
      canvas.height = ch;
      ortho = saved.ortho;
      camera.setProjectionMode(saved.mode);
      if (saved.up) c.setUp(saved.up.x, saved.up.y, saved.up.z);
      if (saved.pos) c.setPosition(saved.pos.x, saved.pos.y, saved.pos.z);
      if (saved.tgt) c.setTarget(saved.tgt.x, saved.tgt.y, saved.tgt.z);
      if (saved.size !== undefined) c.setOrthoSize(saved.size);
      label();
    }
  }

  // Export at paper scale: 3D cut as an image, with Plan symbols and annotations as vectors on top.
  async function exportSheet(format: "svg" | "pdf") {
    if (!view || !view.box)
      return say("Export works on drawing views with a view box");
    if (busy) return;
    busy = true;
    try {
      const sheet = buildSheet(view, scaleDen, notes.data());
      if (withModel) {
        say("Rendering the drawing…");
        const image = await snapshot(sheet);
        if (image) sheet.image = image;
        else
          say("Could not capture the 3D view; exporting lines and text only");
      }
      if (!sheet.image && !sheet.paths.length && !sheet.texts.length)
        return say("Nothing to export in this drawing");
      const base = drawingName.replace(/[^\w\- ]+/g, "_").trim() || "drawing";
      download(
        `${base}.${format}`,
        format === "svg"
          ? new Blob([toSvg(sheet)], { type: "image/svg+xml" })
          : toPdf(sheet),
      );
    } catch (e) {
      say(`Export failed: ${String(e)}`);
    } finally {
      busy = false;
    }
  }

  function place() {
    if (!view) return;
    const { p, y, z, w, h, depth } = view;
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const half = Math.max(h / 2, w / 2 / aspect) * 1.05;
    const fov = fovRad();
    const target = add(p, mul(z, -depth / 2));
    const dist = ortho ? depth / 2 + Math.max(w, h) : half / Math.tan(fov / 2);
    const pos = add(target, mul(z, dist));
    camera.setProjectionMode(ortho ? "orthographic" : "perspective");
    camera.setUp(...y);
    camera.setPosition(...pos);
    camera.setTarget(...target);
    if (ortho) camera.setOrthoSize(half);
    label();
  }

  function close() {
    if (!view) return;
    view = null;
    free = false;
    notes.clear();
    bar.style.display = "none";
    camera.setProjectionMode("perspective");
    camera.setUp(0, 1, 0);
  }

  // Keeps what is on the side where dot(point, n) <= dot(at, n).
  const plane = (n: N3, at: N3, cap = false): SectionPlane => ({
    axis: "down",
    position: 0,
    enabled: true,
    normal: n,
    distance: dot(at, n),
    showCap: cap,
    showOutlines: cap,
    showGizmo: false,
  });

  return {
    get active() {
      return view !== null;
    },
    // true while the plan is locked (pan/zoom only); false in free orbit
    get locked() {
      return view !== null && !free;
    },
    afterRender,
    close,
    // hidden: express ids switched off by the viewer (layers, user), so their Plan symbols are not drawn.
    async open(
      id: number,
      props: Record<string, unknown>,
      hidden: Set<number> = new Set(),
      name = "drawing",
    ) {
      model ??= readModel(await getText());
      if (signal.aborted) return;
      const next = readView(model, id, [shift.x, shift.y, shift.z]);
      if (!next) return say("This drawing has no readable camera");
      view = next;
      ortho = next.box;
      drawingName = name;
      free = false;
      const scale = String(props.Scale ?? "");
      const [sa, sb] = scale.split("/").map(Number);
      scaleDen = sb / sa || 100;
      const inc = String(props.Include ?? "");
      include = inc ? select(model, inc) : null;
      if (include && include.size === 0) include = null;
      exclude = select(model, String(props.Exclude ?? ""));
      bar.style.display = "flex";
      place();
      const count = notes.load(model, id, [shift.x, shift.y, shift.z], scale, {
        view: next,
        include,
        exclude,
        hidden,
        plan: next.box && next.z[1] > 0.9, // looking down = plan view
      });
      if (!count) say("No annotations in this drawing's group");
    },
    update: notes.update,
    visible(hiddenIds: Set<number>, isolatedIds: Set<number> | null) {
      if (!view) return { hiddenIds, isolatedIds };
      const hidden = new Set(hiddenIds);
      exclude.forEach((i) => hidden.add(i));
      const isolated =
        include && isolatedIds
          ? new Set([...isolatedIds].filter((i) => include!.has(i)))
          : (include ?? isolatedIds);
      return { hiddenIds: hidden, isolatedIds: isolated };
    },
    // Spread over the normal render options; empty when no drawing is open.
    overrides(
      hiddenIds: Set<number>,
      isolatedIds: Set<number> | null,
    ): Partial<RenderOptions> {
      if (!view) return {};
      const { p, x, y, z, w, h, depth, box } = view;
      const cut = plane(z, p, true);
      cut.capStyle = {
        fillColor:
          style === "solid"
            ? [0.15, 0.15, 0.15, 1]
            : style === "hatch"
              ? [0.85, 0.85, 0.85, 1]
              : [1, 1, 1, 1],
        strokeColor: [0, 0, 0, 1],
        pattern: style === "hatch" ? "diagonal" : "solid",
        spacingPx: 7,
        angleRad: Math.PI / 4,
        widthPx: 1,
      };
      const extra = [plane(mul(z, -1), add(p, mul(z, -depth)))];
      if (box) {
        for (const [axis, size] of [
          [x, w],
          [y, h],
        ] as const) {
          extra.push(plane(axis, add(p, mul(axis, size / 2))));
          extra.push(plane(mul(axis, -1), add(p, mul(axis, -size / 2))));
        }
      }
      return {
        ...this.visible(hiddenIds, isolatedIds),
        clearColor: [1, 1, 1, 1],
        sectionPlane: cut,
        extraSectionPlanes: extra,
        clipBox: undefined,
        visualEnhancement: {
          separationLines: { enabled: true, quality: "high", intensity: 1 },
        },
      };
    },
  };
}