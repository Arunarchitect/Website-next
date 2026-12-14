// Draws a Bonsai drawing's annotations (lines, dimensions, levels, text) and the Plan representations
// of the elements in view as an SVG overlay.
import type { Renderer } from "@ifc-lite/renderer";
import { add, argsOf, axisPlacement, list, mul, ref, toScene, vec, worldPlacement } from "./drawing";
import type { Frame, Model, N3, View } from "./drawing";
import { createSelector, str } from "./selector";

export type Line = { pts: N3[]; dim: boolean; plan: boolean };
export type Text = { at: N3; along: N3; text: string; align: string };
export type LoadOptions = {
  view: View;
  include: Set<number> | null;
  exclude: Set<number>;
  hidden: Set<number>;
  plan: boolean; // true for views that look down (plan views)
};
type Tf = (v: N3) => N3;
type Ctx = { plan: boolean; kind: string; owner: number; objectType: string; placed: Frame };

const NS = "http://www.w3.org/2000/svg";
const TAU = Math.PI * 2;
const mod = (a: number) => ((a % TAU) + TAU) % TAU;

const apply = (f: Frame, v: N3): N3 => add(f.o, add(add(mul(f.x, v[0]), mul(f.y, v[1])), mul(f.z, v[2])));
const dot = (a: N3, b: N3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: N3, b: N3): N3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: N3): N3 => mul(a, 1 / (Math.hypot(...a) || 1));
const cross = (a: N3, b: N3): N3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const point = (s: string): N3 => {
  const v = list(s).map(Number);
  return [v[0] || 0, v[1] || 0, v[2] || 0];
};

// Arc through three points (IfcArcIndex), sampled. Works in the XY plane of the curve.
function arcThrough(p: N3, q: N3, r: N3): N3[] {
  const d = 2 * (p[0] * (q[1] - r[1]) + q[0] * (r[1] - p[1]) + r[0] * (p[1] - q[1]));
  if (Math.abs(d) < 1e-12) return [p, r];
  const sp = p[0] ** 2 + p[1] ** 2;
  const sq = q[0] ** 2 + q[1] ** 2;
  const sr = r[0] ** 2 + r[1] ** 2;
  const cx = (sp * (q[1] - r[1]) + sq * (r[1] - p[1]) + sr * (p[1] - q[1])) / d;
  const cy = (sp * (r[0] - q[0]) + sq * (p[0] - r[0]) + sr * (q[0] - p[0])) / d;
  const rad = Math.hypot(p[0] - cx, p[1] - cy);
  const a0 = Math.atan2(p[1] - cy, p[0] - cx);
  const s1 = mod(Math.atan2(q[1] - cy, q[0] - cx) - a0);
  const s2 = mod(Math.atan2(r[1] - cy, r[0] - cx) - a0);
  const sweep = s1 <= s2 ? s2 : s2 - TAU; // the middle point decides the direction
  return Array.from({ length: 17 }, (_, i) => {
    const t = a0 + (sweep * i) / 16;
    return [cx + rad * Math.cos(t), cy + rad * Math.sin(t), p[2]] as N3;
  });
}

export function createAnnotations(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  camera: ReturnType<Renderer["getCamera"]>,
  signal: AbortSignal,
) {
  const svg = document.createElementNS(NS, "svg");
  svg.style.cssText = "position:absolute;pointer-events:none;overflow:hidden;z-index:5";
  host.appendChild(svg);
  signal.addEventListener("abort", () => svg.remove());

  let lines: Line[] = [];
  let texts: Text[] = [];
  let paper = 0.25; // model metres for 2.5 mm text on paper
  let imperial = false;
  let shown = true;
  let last = "";

  const length = (m: number) => {
    if (!imperial) return String(Math.round(m * 1000));
    const inches = Math.round(Math.abs(m) / 0.0254);
    return `${m < 0 ? "-" : ""}${Math.floor(inches / 12)}'-${inches % 12}"`;
  };

  function load(model: Model, drawingId: number, shift: N3, scale: string, opts: LoadOptions) {
    lines = [];
    texts = [];
    last = "";
    imperial = model.unit === 0.3048 || model.unit === 0.0254;
    const [a, b] = scale.split("/").map(Number);
    paper = 0.0025 * (b / a || 100);

    // Members of the drawing's group, and the product each annotation is assigned to.
    const rels: { members: number[]; group: number }[] = [];
    const product = new Map<number, number>();
    model.ents.forEach((e, id) => {
      if (e.type === "IFCRELASSIGNSTOGROUP") {
        const g = argsOf(model, id);
        rels.push({ members: list(g[4]).map(ref), group: ref(g[6]) });
      } else if (e.type === "IFCRELASSIGNSTOPRODUCT") {
        const g = argsOf(model, id);
        list(g[4]).forEach((m) => product.set(ref(m), ref(g[6])));
      }
    });
    const groups = new Set(
      rels.filter((r) => r.members.includes(drawingId) && model.ents.get(r.group)?.type === "IFCGROUP").map((r) => r.group),
    );
    const members = new Set(rels.filter((r) => groups.has(r.group)).flatMap((r) => r.members));
    members.delete(drawingId);

    // IfcOpenShell-style queries: {{Name}}, {{type.Name}}, {{storey.Name}}, {{Pset.Prop}}, ``upper({{Name}})``
    const selector = createSelector(model);
    const typeOf = selector.typeOf;

    const found: Record<string, number> = {};
    const world = (v: N3): N3 => add(toScene(mul(v, model.unit)), mul(toScene(shift), -1));

    const addLine = (pts: N3[], ctx: Ctx) => {
      if (pts.length < 2) return;
      const w = pts.map(world);
      if (ctx.plan) {
        lines.push({ pts: w, dim: false, plan: true });
        return;
      }
      const dim = /DIMENSION/.test(ctx.kind);
      lines.push({ pts: w, dim, plan: false });
      if (dim) {
        for (let i = 1; i < pts.length; i++) {
          const d = pts[i].map((v, k) => v - pts[i - 1][k]);
          const mid = mul(add(w[i - 1], w[i]), 0.5);
          const dir = add(w[i], mul(w[i - 1], -1));
          const len = Math.hypot(...dir) || 1;
          texts.push({ at: mid, along: add(mid, mul(dir, 1 / len)), text: length(Math.hypot(...d) * model.unit), align: "bottom-middle" });
        }
      } else if (/(PLAN|SECTION)_LEVEL/.test(ctx.kind)) {
        const z = pts[0][2] * model.unit;
        texts.push({ at: w[0], along: add(w[0], toScene(ctx.placed.x)), text: `${z >= 0 ? "+" : ""}${length(z)}`, align: "bottom-left" });
      }
    };

    // Reads one representation item; tf maps its local points into IFC world coordinates.
    const item = (itemId: number, tf: Tf, ctx: Ctx): void => {
      const type = model.ents.get(itemId)?.type;
      const g = argsOf(model, itemId);
      if (!ctx.plan) {
        const label = `${ctx.objectType || "(no ObjectType)"} | ${type}`;
        found[label] = (found[label] ?? 0) + 1;
      }

      if (type === "IFCINDEXEDPOLYCURVE") {
        const coords = list(argsOf(model, ref(g[0]))[0]).map(point);
        const pts: N3[] = [];
        const push = (q: N3) => {
          const l = pts[pts.length - 1];
          if (!l || l.some((v, k) => v !== q[k])) pts.push(q);
        };
        if (g[1] && g[1] !== "$") {
          for (const seg of list(g[1])) {
            const ps = (seg.match(/\d+/g) ?? []).map((n) => coords[Number(n) - 1]).filter(Boolean);
            if (/^IFCARCINDEX/i.test(seg) && ps.length === 3) arcThrough(ps[0], ps[1], ps[2]).forEach(push);
            else ps.forEach(push);
          }
        } else coords.forEach(push);
        addLine(pts.map(tf), ctx);
      } else if (type === "IFCPOLYLINE") {
        addLine(list(g[0]).map((p) => tf(vec(model, ref(p), [0, 0, 0]))), ctx);
      } else if (type === "IFCGEOMETRICCURVESET" || type === "IFCGEOMETRICSET") {
        list(g[0]).forEach((s) => item(ref(s), tf, ctx));
      } else if (type === "IFCCOMPOSITECURVE") {
        // segment = (Transition, SameSense, ParentCurve)
        list(g[0]).forEach((s) => item(ref(argsOf(model, ref(s))[2]), tf, ctx));
      } else if (type === "IFCANNOTATIONFILLAREA") {
        item(ref(g[0]), tf, ctx);
      } else if (type === "IFCCIRCLE") {
        const c = axisPlacement(model, ref(g[0]));
        const r = Number(g[1]);
        addLine(
          Array.from({ length: 33 }, (_, i) => {
            const t = (i / 32) * TAU;
            return tf(apply(c, [r * Math.cos(t), r * Math.sin(t), 0]));
          }),
          ctx,
        );
      } else if (type === "IFCTRIMMEDCURVE") {
        // door swings: an IfcCircle trimmed by angles or by points
        const basisId = ref(g[0]);
        if (model.ents.get(basisId)?.type !== "IFCCIRCLE") return item(basisId, tf, ctx);
        const c = argsOf(model, basisId);
        const frame = axisPlacement(model, ref(c[0]));
        const r = Number(c[1]);
        const trim = (s: string): number | null => {
          let at: N3 | null = null;
          for (const t of list(s)) {
            const m = t.match(/^IFCPARAMETERVALUE\(([^)]*)\)/i);
            if (m) return Number(m[1]) * model.angle;
            if (t.startsWith("#")) at = vec(model, ref(t), [0, 0, 0]);
          }
          if (!at) return null;
          const d = sub(at, frame.o);
          return Math.atan2(dot(d, frame.y), dot(d, frame.x));
        };
        const a0 = trim(g[1]);
        const a1 = trim(g[2]);
        if (a0 === null || a1 === null) return;
        const sweep = g[3] === ".F." ? mod(a1 - a0) - TAU : mod(a1 - a0);
        addLine(
          Array.from({ length: 25 }, (_, i) => {
            const t = a0 + (sweep * i) / 24;
            return tf(apply(frame, [r * Math.cos(t), r * Math.sin(t), 0]));
          }),
          ctx,
        );
      } else if (type === "IFCTEXTLITERAL" || type === "IFCTEXTLITERALWITHEXTENT") {
        if (ctx.plan) return;
        const p = axisPlacement(model, ref(g[1]));
        const element = product.get(ctx.owner) ?? ctx.owner;
        const text = selector.fill(element, str(g[0]));
        const at = world(tf(p.o));
        const dir = add(world(tf(add(p.o, p.x))), mul(at, -1));
        const len = Math.hypot(...dir) || 1;
        texts.push({ at, along: add(at, mul(dir, 1 / len)), text, align: str(g[4]) || "bottom-left" });
      } else if (type === "IFCMAPPEDITEM") {
        const map = argsOf(model, ref(g[0])); // IfcRepresentationMap: MappingOrigin, MappedRepresentation
        const origin = axisPlacement(model, ref(map[0]));
        const op = argsOf(model, ref(g[1])); // transformation operator: axis1, axis2, origin, scale, axis3
        const ax = unit(vec(model, ref(op[0]), [1, 0, 0]));
        const ay = unit(vec(model, ref(op[1]), [-ax[1], ax[0], 0]));
        const az = unit(vec(model, ref(op[4]), cross(ax, ay)));
        const loc = vec(model, ref(op[2]), [0, 0, 0]);
        const s = op[3] && op[3] !== "$" ? Number(op[3]) || 1 : 1;
        const mapped: Tf = (p) => {
          const d = sub(p, origin.o);
          const q: N3 = [dot(d, origin.x), dot(d, origin.y), dot(d, origin.z)];
          return tf(add(loc, mul(add(add(mul(ax, q[0]), mul(ay, q[1])), mul(az, q[2])), s)));
        };
        const items = argsOf(model, ref(map[1]))[3];
        if (items) list(items).forEach((x) => item(ref(x), mapped, ctx));
      }
    };

    // Annotations of the drawing's group.
    members.forEach((id) => {
      if (model.ents.get(id)?.type !== "IFCANNOTATION") return;
      const a = argsOf(model, id);
      const typeArgs = typeOf.has(id) ? argsOf(model, typeOf.get(id)!) : [];
      // ObjectType first, then the type, PredefinedType and names
      const kind = [a[4], typeArgs[4], typeArgs[8], a[7], a[2], typeArgs[2]]
        .map((v) => (v?.startsWith(".") ? v.slice(1, -1) : str(v)))
        .join(" ")
        .toUpperCase();
      const shape = argsOf(model, ref(a[6]));
      if (!shape[2]) return;
      const placed = worldPlacement(model, ref(a[5]));
      const ctx: Ctx = { plan: false, kind, owner: id, objectType: str(a[4]), placed };
      const tf: Tf = (v) => apply(placed, v);
      for (const rep of list(shape[2])) {
        const items = argsOf(model, ref(rep))[3];
        if (items) list(items).forEach((s) => item(ref(s), tf, ctx));
      }
    });

    // Plan representations of the elements inside the view box (door swings, window symbols, ...).
    if (opts.plan) {
      const { view } = opts;
      model.ents.forEach((e, id) => {
        if (e.args[0] !== "'" || e.type === "IFCANNOTATION") return; // IfcRoot entities only
        if (opts.hidden.has(id) || opts.exclude.has(id) || (opts.include && !opts.include.has(id))) return;
        const a = argsOf(model, id);
        const placement = ref(a[5]);
        const definition = ref(a[6]);
        if (model.ents.get(placement)?.type !== "IFCLOCALPLACEMENT") return;
        if (model.ents.get(definition)?.type !== "IFCPRODUCTDEFINITIONSHAPE") return;
        const reps = list(argsOf(model, definition)[2] ?? "()")
          .map(ref)
          .filter((r) => str(argsOf(model, r)[1]) === "Plan");
        if (!reps.length) return;
        const placed = worldPlacement(model, placement);
        const rel = sub(world(placed.o), view.p);
        const t = dot(rel, view.z);
        if (t > 0.05 || t < -view.depth - 0.05) return; // origin between the cut plane and the view depth
        if (Math.abs(dot(rel, view.x)) > view.w / 2 + 5 || Math.abs(dot(rel, view.y)) > view.h / 2 + 5) return;
        const ctx: Ctx = { plan: true, kind: "", owner: id, objectType: "", placed };
        const tf: Tf = (v) => apply(placed, v);
        for (const r of reps) {
          const items = argsOf(model, r)[3];
          if (items) list(items).forEach((s) => item(ref(s), tf, ctx));
        }
      });
    }

    console.debug("ANNOTATION KINDS", JSON.stringify(found, null, 2));
    return lines.length + texts.length;
  }

  function update() {
    if (!shown || (!lines.length && !texts.length)) {
      if (svg.childElementCount) svg.replaceChildren();
      last = "";
      return;
    }
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const to = (p: N3) => camera.projectToScreen({ x: p[0], y: p[1], z: p[2] }, w, h);

    // Redraw only when the view changed.
    const probe = lines[0]?.pts[0] ?? texts[0].at;
    const key = JSON.stringify([w, h, to(probe), to(add(probe, [1, 1, 1]))]);
    if (key === last) return;
    last = key;
    Object.assign(svg.style, { left: `${canvas.offsetLeft}px`, top: `${canvas.offsetTop}px`, width: `${w}px`, height: `${h}px` });

    const up = camera.getUp();
    const o = to(probe);
    const one = to(add(probe, [up.x, up.y, up.z]));
    const pxPerMetre = o && one ? Math.hypot(one.x - o.x, one.y - o.y) : 50;
    const size = Math.min(40, Math.max(7, paper * pxPerMetre));

    const nodes: SVGElement[] = [];
    const node = (tag: string, attrs: Record<string, string | number>) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      nodes.push(el);
      return el;
    };
    for (const line of lines) {
      const pts = line.pts.map(to).filter((p) => p !== null);
      node("polyline", {
        points: pts.map((p) => `${p!.x},${p!.y}`).join(" "),
        fill: "none",
        stroke: line.plan ? "#555" : "#000",
        "stroke-width": line.plan ? 0.8 : 1,
      });
      if (line.dim) for (const p of pts) node("path", { d: `M${p!.x - 4},${p!.y + 4}l8,-8`, stroke: "#000", "stroke-width": 1.5 });
    }
    for (const t of texts) {
      const p = to(t.at);
      const q = to(t.along);
      if (!p || !q) continue;
      let angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      if (angle > 90 || angle <= -90) angle += 180; // keep text readable
      const [v, hz = "middle"] = t.align === "center" ? ["center"] : t.align.split("-");
      const el = node("text", {
        transform: `translate(${p.x},${p.y}) rotate(${angle})`,
        "font-size": size,
        "font-family": "system-ui",
        "text-anchor": hz === "left" ? "start" : hz === "right" ? "end" : "middle",
        fill: "#000",
        stroke: "#fff",
        "stroke-width": 3,
        "paint-order": "stroke",
      });
      const rows = t.text.split(/\r?\n|\\n/);
      const first = v === "top" ? 0.8 : v === "bottom" ? -0.25 - (rows.length - 1) * 1.2 : 0.35 - (rows.length - 1) * 0.6;
      rows.forEach((row, i) => {
        const span = document.createElementNS(NS, "tspan");
        span.setAttribute("x", "0");
        span.setAttribute("dy", `${i ? 1.2 : first}em`);
        span.textContent = row;
        el.appendChild(span);
      });
    }
    svg.replaceChildren(...nodes);
  }

  return {
    load,
    update,
    data: () => ({ lines, texts }),
    clear() {
      lines = [];
      texts = [];
      update();
    },
    toggle() {
      shown = !shown;
      last = "";
      return shown;
    },
  };
}