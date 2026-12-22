// Drawers and cupboard shutters that open in Walk and Fly.
// Everything near you that opens has a dot: tap it to open or close. The button (E in Walk) does the
// same for the one you face, and a double-tap works on the object itself. A shutter's dot stays at the
// cupboard, not on the open leaf. The panel at the top opens all in view one by one, or closes all.
//   Drawer:  an assembly (IfcRelAggregates) with "drawer" in its name or type. Slides out with
//            everything in it: its own parts, and loose objects lying inside the box.
//   Shutter: a furniture part with "shutter" or "door" in its name. Swings on the side away from its handle,
//            or on the side given by a "Hinge" property (Left or Right, seen from the front).
// Builds its own DOM, like explain.ts. Call update() every frame, before the render.
import { extractPropertiesOnDemand, extractRelationshipsOnDemand } from "@ifc-lite/parser";
import type { IfcDataStore } from "@ifc-lite/parser";
import type { Renderer } from "@ifc-lite/renderer";
import { kindOf } from "./labels";
import { add, asBox, centerOf, clamp, dot, idsOfTypes, mul, norm, sub, toV3, typeNameOf } from "./ifc-utils";
import type { Box, V3 } from "./ifc-utils";
import { sceneSource } from "./walk";
import type { SceneLike } from "./walk";

// ---------- Tuning ----------
const NEAR = 3.5; // metres; dots appear this close
const REACH = 3; // metres; the button and E work this close
const FACING = 28; // degrees off the middle of the screen that still count as facing it
const MAX_DOTS = 16;
const DOT_GAP = 30; // px between dots; closer ones show when you step nearer
const RAY_MS = 40; // time between checks whether a dot is behind something
const ONE_BY_ONE_MS = 160; // Open all: time between two
const CARD_REACH = 5; // metres; the contents list goes away when you walk further off
const PULL = 0.85; // how far a drawer comes out, as a part of its depth
const MAX_PULL = 0.6; // metres
const SWING = (95 * Math.PI) / 180; // how far a shutter opens
const MOVE_S = 0.45; // seconds to open or close
const LOOSE = 0.003; // metres a loose object may stick out of the drawer's box: more, and a worktop above counts as contents
const TOUCH = 0.03; // metres; boards this close above or below a shutter belong to its cupboard
const SETBACK = 0.15; // metres; and this far behind it
const BEHIND = 0.3; // metres; how much of their depth counts

// ---------- Names ----------
const DRAWER = /drawer/i;
const SHUTTER = /shutter|\bdoors?\b/i;
const FRONT = /front|\bface\b/i;
const INNER = /inner|\bback\b/i; // "Drawer Inner Front" is part of the box
const FITTING = /handle|knob|\bpull\b|runner|channel|hinge|slider/i;
const HANDLE = /handle|knob|\bpull\b/i;
// Parts of the building or the cupboard, never things kept in a drawer.
const FIXED = /COVERING|SLAB|WALL|PLATE|BEAM|COLUMN|SEGMENT|FITTING|OUTLET|SWITCHING|PROTECTIVE/i;
const BOARD = /SYSTEMFURNITUREELEMENT|PLATE|MEMBER|FASTENER/i; // classes the box itself is made of

type Move = { kind: "slide"; by: V3 } | { kind: "swing"; pivot: V3; angle: number };
type Item = {
  key: number; // assembly or shutter id
  name: string; // "Drawer", "Cupboard"
  ids: number[]; // everything that moves
  inside: { label: string; ids: number[] }[];
  hold: number[]; // the drawer's own box: loose objects inside it come along
  mark: V3; // where its dot goes, just in front of the closed front
  move: Move;
  t: number; // 0 closed, 1 open (before easing)
  goal: 0 | 1;
  at: number; // eased position the meshes are at now
};

type Deps = {
  store: IfcDataStore;
  view: () => { hiddenIds: Set<number>; isolatedIds: Set<number> | null };
  skip: () => Iterable<number>; // never contents: spaces, openings, annotations, type definitions
  highlight: (ids: Set<number> | null) => void;
  onMoved: () => void; // something opened or closed
  say: (msg: string) => void;
};

const both = (names: string[]) => names.flatMap((n) => [`IFC${n.toUpperCase()}`, `Ifc${n}`]);
const flat = (v: V3): V3 => norm({ x: v.x, y: 0, z: v.z });
const ease = (t: number) => t * t * (3 - 2 * t);

export function createOpenables(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  deps: Deps,
  signal: AbortSignal,
) {
  const { store } = deps;
  const scene = renderer.getScene();
  const camera = renderer.getCamera();
  const source = sceneSource(scene as unknown as SceneLike);
  const boxOf = (id: number) => asBox(source.bounds(id));

  let items: Item[] | null = null; // read on first use
  const owner = new Map<number, Item>(); // moving object -> its drawer or shutter
  const loose = new Set<number>(); // walked through while open: their collision shape stays where it was

  // ---------- Reading the model ----------
  const relations = (id: number) => extractRelationshipsOnDemand(store, id).relations ?? [];
  const childrenOf = (id: number) =>
    relations(id)
      .filter((r) => /aggregates/i.test(r.relationshipType) && r.direction !== "inverse")
      .map((r) => r.entity.id);
  const parentOf = (id: number) =>
    relations(id).find((r) => /aggregates/i.test(r.relationshipType) && r.direction === "inverse")?.entity.id;

  // The object's own name, or its type's when the name is only the class ("SystemFurnitureElement").
  const labels = new Map<number, string>();
  function labelOf(id: number): string {
    let text = labels.get(id);
    if (text === undefined) {
      const cls = typeNameOf(store, id).replace(/^ifc/i, "");
      const name = (store.entities.getName(id) || "").trim();
      const plain = !name || name.toLowerCase() === cls.toLowerCase();
      const type = plain ? relations(id).find((r) => /definesbytype/i.test(r.relationshipType))?.entity.name : "";
      text = plain ? type || kindOf(cls) : name;
      labels.set(id, text);
    }
    return text;
  }
  const typeLabel = (id: number) =>
    relations(id).find((r) => /definesbytype/i.test(r.relationshipType))?.entity.name ?? "";

  function points(ids: number[]): V3[] {
    const out: V3[] = [];
    for (const id of ids)
      for (const p of source.pieces(id) ?? []) {
        const o = p.origin;
        const [ox, oy, oz] = o ? [o[0], o[1], o[2]] : [0, 0, 0];
        for (let i = 0; i + 2 < p.positions.length; i += 3)
          out.push({ x: p.positions[i] + ox, y: p.positions[i + 1] + oy, z: p.positions[i + 2] + oz });
      }
    return out;
  }
  // Extent of points along a direction.
  function span(pts: V3[], d: V3): [number, number] {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      const v = dot(p, d);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return [lo, hi];
  }
  // The way a panel faces, sign unknown: the horizontal direction with the most surface.
  // Read from the mesh, so furniture at an angle works too.
  function facing(ids: number[]): V3 | null {
    const dirs: { n: V3; area: number }[] = [];
    for (const id of ids)
      for (const p of source.pieces(id) ?? []) {
        const v = p.positions;
        for (let i = 0; i + 2 < p.indices.length; i += 3) {
          const [a, b, c] = [p.indices[i] * 3, p.indices[i + 1] * 3, p.indices[i + 2] * 3];
          const [ux, uy, uz] = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]];
          const [wx, wy, wz] = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
          const n = { x: uy * wz - uz * wy, y: uz * wx - ux * wz, z: ux * wy - uy * wx };
          const area = Math.hypot(n.x, n.y, n.z);
          if (area < 1e-10 || Math.abs(n.y) > 0.3 * area) continue;
          const f = flat(n);
          const same = dirs.find((d) => Math.abs(dot(d.n, f)) > 0.98);
          if (same) same.area += area;
          else dirs.push({ n: f, area });
        }
      }
    return dirs.sort((a, b) => b.area - a.area)[0]?.n ?? null;
  }
  const union = (ids: number[]): Box | null => {
    let u: Box | null = null;
    for (const id of ids) {
      const b = boxOf(id);
      if (!b) continue;
      u = u
        ? {
            min: { x: Math.min(u.min.x, b.min.x), y: Math.min(u.min.y, b.min.y), z: Math.min(u.min.z, b.min.z) },
            max: { x: Math.max(u.max.x, b.max.x), y: Math.max(u.max.y, b.max.y), z: Math.max(u.max.z, b.max.z) },
          }
        : b;
    }
    return u;
  };

  // Every object with geometry below an assembly.
  function partsOf(id: number, out: number[] = [], seen = new Set<number>()): number[] {
    if (seen.has(id)) return out;
    seen.add(id);
    for (const c of childrenOf(id)) {
      if (boxOf(c)) out.push(c);
      partsOf(c, out, seen);
    }
    return out;
  }

  const isFitting = (id: number) => FITTING.test(labelOf(id)) || FITTING.test(typeLabel(id));

  function readDrawer(id: number): Item | null {
    const parts = partsOf(id);
    const fronts = parts.filter((p) => {
      const text = `${labelOf(p)} ${typeLabel(p)}`;
      return FRONT.test(text) && !INNER.test(text) && !HANDLE.test(text);
    });
    const contents = parts.filter((p) => !fronts.includes(p) && !BOARD.test(typeNameOf(store, p)) && !isFitting(p));
    const body = parts.filter((p) => !fronts.includes(p) && !contents.includes(p) && !isFitting(p));
    if (!fronts.length || !body.length) return null;
    const n = facing(fronts);
    if (!n) return null;
    const pts = points(body);
    const [lo, hi] = span(pts, n);
    const [flo, fhi] = span(points(fronts), n);
    const out = (flo + fhi) / 2 >= (lo + hi) / 2 ? 1 : -1;
    return {
      key: id,
      name: labelOf(id),
      ids: parts,
      inside: [{ label: "", ids: contents }], // grouped below, once loose objects are added
      hold: body,
      mark: add(centerOf(union(fronts)!), mul(n, out * ((fhi - flo) / 2 + 0.02))),
      move: { kind: "slide", by: mul(n, out * Math.min(MAX_PULL, (hi - lo) * PULL)) },
      t: 0,
      goal: 0,
      at: 0,
    };
  }

  // Left or Right, seen from the front, from any property set.
  const hingeOf = (id: number) => {
    for (const set of extractPropertiesOnDemand(store, id))
      for (const p of set.properties)
        if (/^hinge$/i.test(p.name)) return /left/i.test(String(p.value)) ? "left" : /right/i.test(String(p.value)) ? "right" : null;
    return null;
  };
  // Which side of a leaf its cupboard is on: more than 0 along n, less than 0 against it. Only boards that
  // meet this leaf count, by how far they reach to each side. Others belong to the next cupboard.
  function cupboardSide(id: number, own: Box, n: V3, boards: number[]): number {
    const side = { x: n.z, y: 0, z: -n.x };
    const along = (b: Box, d: V3) =>
      span([b.min, b.max, { ...b.min, x: b.max.x }, { ...b.min, z: b.max.z }], d);
    const [slo, shi] = along(own, side);
    const [nlo, nhi] = along(own, n);
    const mid = (nlo + nhi) / 2;
    let sum = 0;
    for (const id2 of boards) {
      const b = id2 === id ? null : boxOf(id2);
      if (!b || b.min.y > own.max.y + TOUCH || b.max.y < own.min.y - TOUCH) continue;
      const [blo, bhi] = along(b, side);
      const [dlo, dhi] = along(b, n);
      const shared = Math.min(shi, bhi) - Math.max(slo, blo) + TOUCH; // a side panel may stand just beside the leaf
      if (shared <= 0 || dlo > nhi + SETBACK || dhi < nlo - SETBACK) continue;
      sum += shared * (clamp(dhi - mid, 0, BEHIND) - clamp(mid - dlo, 0, BEHIND));
    }
    return sum;
  }

  function readShutter(id: number, handles: number[], boards: number[]): Item | null {
    const n = facing([id]);
    const own = boxOf(id);
    if (!n || !own) return null;
    const side = { x: n.z, y: 0, z: -n.x };
    const pts = points([id]);
    const [slo, shi] = span(pts, side);
    const [nlo, nhi] = span(pts, n);
    if (shi - slo < 0.12 || nhi - nlo > 0.08 || own.max.y - own.min.y < 0.15) return null; // not a leaf
    const grips = handles.filter((h) => {
      const b = boxOf(h);
      if (!b) return false;
      const c = centerOf(b);
      return (
        c.y > own.min.y && c.y < own.max.y &&
        dot(c, side) > slo && dot(c, side) < shi &&
        dot(c, n) > nlo - 0.08 && dot(c, n) < nhi + 0.08
      );
    });
    const mid = { s: (slo + shi) / 2, n: (nlo + nhi) / 2 };
    const parent = parentOf(id);
    const whole = parent === undefined ? null : union(partsOf(parent));
    const grip = grips.length ? centerOf(union(grips)!) : null;
    // Outwards is where the handle is, else away from the cupboard behind it.
    const away = grip
      ? dot(grip, n) - mid.n
      : whole
        ? mid.n - dot(centerOf(whole), n)
        : -cupboardSide(id, own, n, boards);
    if (Math.abs(away) < 1e-6) return null; // no way to tell which side is the front
    const out = away > 0 ? 1 : -1;
    // Hinged as its property says, else away from the handle, else near the end of the cupboard.
    const said = hingeOf(id);
    const rightIsHigh = out > 0; // seen from the front, `side` runs to the right when the panel faces along n
    const hinge =
      said !== null
        ? (said === "right") === rightIsHigh
          ? shi
          : slo
        : (grip ? dot(grip, side) < mid.s : whole ? mid.s > dot(centerOf(whole), side) : !rightIsHigh)
          ? shi
          : slo;
    const face = out > 0 ? nhi : nlo;
    const pivot = add(add(mul(side, hinge), mul(n, face)), { x: 0, y: own.min.y, z: 0 });
    const leaf = mul(side, hinge === shi ? -1 : 1); // from the hinge to the free edge
    const front = mul(n, out);
    return {
      key: id,
      name: "Shutter",
      ids: [id, ...grips],
      inside: [],
      hold: [],
      mark: add(centerOf(own), mul(front, (nhi - nlo) / 2 + 0.02)),
      move: { kind: "swing", pivot, angle: leaf.z * front.x - leaf.x * front.z > 0 ? SWING : -SWING },
      t: 0,
      goal: 0,
      at: 0,
    };
  }

  function read(): Item[] {
    const found: Item[] = [];
    const parents = idsOfTypes(store, both(["ElementAssembly", "Furniture", "FurnishingElement", "SystemFurnitureElement"]));
    for (const id of parents) {
      if (!DRAWER.test(`${store.entities.getName(id)} ${typeLabel(id)}`)) continue;
      const kids = childrenOf(id);
      // A chest of drawers: its drawers open, not the chest.
      if (!kids.length || kids.some((k) => DRAWER.test(store.entities.getName(k) || "") && childrenOf(k).length)) continue;
      const d = readDrawer(id);
      if (d) found.push(d);
    }
    const taken = new Set(found.flatMap((d) => d.ids));

    const furniture = idsOfTypes(store, both(["SystemFurnitureElement", "Furniture", "FurnishingElement", "DiscreteAccessory"]));
    const handles = furniture.filter((id) => !taken.has(id) && HANDLE.test(labelOf(id)));
    for (const id of furniture) {
      if (taken.has(id) || !SHUTTER.test(labelOf(id)) || HANDLE.test(labelOf(id))) continue;
      const s = readShutter(id, handles, furniture);
      if (s) found.push(s);
    }
    for (const s of found) s.ids.forEach((id) => taken.add(id));

    // Things placed in a drawer without being made part of it.
    const drawers = found.filter((d) => d.move.kind === "slide").map((d) => ({ d, box: union(d.hold) }));
    if (drawers.length) {
      const skip = new Set(deps.skip());
      for (const id of source.entityIds()) {
        if (taken.has(id) || skip.has(id)) continue;
        const b = boxOf(id);
        if (!b) continue;
        const home = drawers.find(
          ({ box }) =>
            box &&
            b.min.x > box.min.x - LOOSE && b.max.x < box.max.x + LOOSE &&
            b.min.y > box.min.y - LOOSE && b.max.y < box.max.y + LOOSE &&
            b.min.z > box.min.z - LOOSE && b.max.z < box.max.z + LOOSE,
        );
        if (!home || BOARD.test(typeNameOf(store, id)) || FIXED.test(typeNameOf(store, id)) || isFitting(id)) continue;
        taken.add(id);
        home.d.ids.push(id);
        home.d.inside[0].ids.push(id);
      }
    }
    for (const { d } of drawers) {
      const groups = new Map<string, number[]>();
      for (const id of d.inside[0].ids) {
        const label = labelOf(id).replace(/_/g, " ");
        groups.set(label, [...(groups.get(label) ?? []), id]);
      }
      d.inside = [...groups].map(([label, ids]) => ({ label, ids })).sort((a, b) => b.ids.length - a.ids.length);
    }
    for (const it of found) for (const id of it.ids) owner.set(id, it);
    return found;
  }
  function ensure(): Item[] {
    if (!items) {
      try {
        items = read();
      } catch (e) {
        console.error("drawers", e);
        items = [];
      }
    }
    return items;
  }

  // ---------- Moving ----------
  // Moves the meshes from where they are to `to` (0 closed, 1 open).
  function place(it: Item, to: number) {
    const d = to - it.at;
    if (d === 0) return true;
    const m = it.move;
    let n = 0;
    if (m.kind === "slide") {
      const by: [number, number, number] = [m.by.x * d, m.by.y * d, m.by.z * d];
      n = scene.translateMeshesForEntities(new Map(it.ids.map((id) => [id, by])));
    } else {
      const turn = { angle: m.angle * d, pivot: [m.pivot.x, m.pivot.y, m.pivot.z] as [number, number, number] };
      n = scene.rotateMeshesForEntities(new Map(it.ids.map((id) => [id, turn])));
    }
    it.at = to;
    return n > 0;
  }
  // The renderer does not rebuild moved meshes by itself.
  function upload() {
    const device = renderer.getGPUDevice();
    const pipeline = renderer.getPipeline();
    if (device && pipeline) scene.rebuildPendingBatches(device, pipeline);
  }
  function settled(it: Item) {
    if (it.at === 0) it.ids.forEach((id) => loose.delete(id));
    renderer.invalidateBVHCache(); // Measure and Explain find things where they are now
    deps.onMoved();
  }

  let last: Item | null = null; // the drawer whose contents are listed
  let queue: Item[] = []; // Open all: still to open
  let queueAt = 0;
  function set(it: Item, goal: 0 | 1) {
    if (it.goal === goal) return;
    it.goal = goal;
    if (goal) {
      it.ids.forEach((id) => loose.add(id));
      deps.onMoved();
      last = it;
    } else if (last === it) last = null;
    deps.highlight(null);
    drawPanel();
  }
  function toggle(it: Item) {
    queue = [];
    set(it, it.goal ? 0 : 1);
  }
  const openOnes = () => items?.filter((it) => it.goal) ?? [];
  function openAll() {
    queue = near.filter((n) => n.seen && n.on && !n.it.goal).map((n) => n.it);
    queueAt = 0;
  }
  function shutAll() {
    queue = [];
    openOnes().forEach((it) => set(it, 0));
  }

  // Everything shut at once, without the movement: for a change of mode, drawings and PDFs.
  function closeAll() {
    queue = [];
    const open = items?.filter((it) => it.at !== 0 || it.goal) ?? [];
    if (!open.length) return;
    for (const it of open) {
      place(it, 0);
      it.t = 0;
      it.goal = 0;
    }
    upload();
    open.forEach(settled);
    last = null;
    deps.highlight(null);
    drawPanel();
  }

  // ---------- What is near ----------
  type Near = {
    it: Item;
    d: number; // metres
    x: number; // px on screen
    y: number;
    on: boolean; // on the screen
    off: number; // degrees off the middle of the view
    seen: boolean; // nothing in front of it
    from: V3 | null; // where it was last checked from
  };
  let near: Near[] = [];
  const known = new Map<Item, Near>();
  let rayAt = 0;
  // A drawer's dot goes out with its front; a shutter's stays at the cupboard, where you can reach it.
  const markOf = (it: Item) => (it.move.kind === "slide" ? add(it.mark, mul(it.move.by, it.at)) : it.mark);

  function look() {
    const eye = toV3(camera.getPosition());
    const to = toV3(camera.getTarget());
    if (!eye || !to) return;
    const dir = norm(sub(to, eye));
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const { hiddenIds, isolatedIds } = deps.view();
    const shown = (it: Item) => !hiddenIds.has(it.ids[0]) && (!isolatedIds || isolatedIds.has(it.ids[0]));
    near = [];
    for (const it of ensure()) {
      const m = markOf(it);
      const v = sub(m, eye);
      const d = Math.hypot(v.x, v.y, v.z);
      if (d > NEAR || !shown(it)) {
        known.delete(it);
        continue;
      }
      let n = known.get(it);
      if (!n) known.set(it, (n = { it, d, x: 0, y: 0, on: false, off: 180, seen: false, from: null }));
      const s = camera.projectToScreen(m, w, h);
      n.d = d;
      n.off = (Math.acos(clamp(dot(v, dir) / Math.max(d, 1e-6), -1, 1)) * 180) / Math.PI;
      n.on = !!s && n.off < 90 && s.x > 0 && s.y > 0 && s.x < w && s.y < h;
      if (s) {
        n.x = s.x;
        n.y = s.y;
      }
      near.push(n);
    }
    near.sort((a, b) => a.d - b.d);
  }
  // One ray at a time: is the dot in the open, or behind a wall or another cupboard?
  // Not renderer.pick(): called this often, it clashes with the selection highlight.
  function check(now: number) {
    if (now < rayAt) return;
    const eye = toV3(camera.getPosition());
    if (!eye) return;
    const moved = (n: Near) => !n.from || Math.hypot(n.from.x - eye.x, n.from.y - eye.y, n.from.z - eye.z) > 0.25;
    const n = near.find((q) => q.on && moved(q));
    if (!n) return;
    rayAt = now + RAY_MS;
    const hit = renderer.raycastScene(n.x, n.y, deps.view())?.intersection;
    const p = hit && toV3(hit.point);
    n.seen =
      !hit || !p || owner.get(hit.expressId) === n.it || Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) > n.d - 0.08;
    n.from = eye;
  }
  const recheck = () => known.forEach((n) => (n.from = null));

  // The one you face. Stays with it until another is clearly better, so the button doesn't flicker.
  let aimed: Item | null = null;
  function face() {
    const score = (n: Near) => n.off + n.d * 3 - (n.it === aimed ? 5 : 0);
    let best: Near | null = null;
    for (const n of near)
      if (n.seen && n.on && n.d <= REACH && n.off <= FACING && (!best || score(n) < score(best))) best = n;
    aimed = best?.it ?? null;
  }

  // ---------- DOM ----------
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string, to?: HTMLElement) => {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text; // never innerHTML: names come from the IFC file
    if (el instanceof HTMLButtonElement) el.type = "button";
    to?.appendChild(el);
    return el;
  };
  const layer = make("div", "ifc-dots", "");
  const button = make("button", "ifc-openbtn ifc-glass", "");
  button.style.display = "none";
  button.onclick = () => aimed && toggle(aimed);
  const panel = make("div", "ifc-inside ifc-glass", "");
  panel.style.display = "none";
  const bar = make("div", "ifc-inside-bar", "", panel);
  const openBtn = make("button", "ifc-act", "", bar);
  const shutBtn = make("button", "ifc-act", "", bar);
  const dotsBtn = make("button", "ifc-act ifc-dotsbtn", "◉", bar);
  const list = make("div", "", "", panel);
  openBtn.onclick = openAll;
  openBtn.title = "Open everything in view, one by one";
  shutBtn.onclick = shutAll;
  shutBtn.title = "Close all (Shift+E)";
  host.append(layer, button, panel);
  signal.addEventListener("abort", () => [layer, button, panel].forEach((el) => el.remove()));
  const keyboard = window.matchMedia("(pointer: fine)").matches;

  // Dots on or off, remembered in this browser.
  let dots = true;
  try {
    dots = localStorage.getItem("ifc-open-dots") !== "off";
  } catch {}
  dotsBtn.title = "Dots on drawers and shutters";
  dotsBtn.setAttribute("aria-label", dotsBtn.title);
  const drawDotsBtn = () => {
    dotsBtn.classList.toggle("on", dots);
    dotsBtn.setAttribute("aria-pressed", String(dots));
  };
  dotsBtn.onclick = () => {
    dots = !dots;
    drawDotsBtn();
    try {
      localStorage.setItem("ifc-open-dots", dots ? "on" : "off");
    } catch {}
  };
  drawDotsBtn();

  const what = (it: Item) => `${it.goal ? "Close" : "Open"} ${it.move.kind === "slide" ? "drawer" : "shutter"}`;
  const show = (el: HTMLElement, yes: boolean) => {
    const v = yes ? "" : "none";
    if (el.style.display !== v) el.style.display = v;
  };
  const write = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };

  const pool: HTMLButtonElement[] = [];
  const dotOf = new Map<HTMLButtonElement, Item>();
  function drawDots() {
    const placed: Near[] = [];
    if (dots && on)
      // The faced one first, then the nearest.
      for (const n of [...near].sort((a, b) => Number(b.it === aimed) - Number(a.it === aimed))) {
        if (placed.length >= MAX_DOTS) break;
        if (!n.on || !n.seen) continue;
        if (placed.some((q) => Math.hypot(q.x - n.x, q.y - n.y) < DOT_GAP)) continue;
        placed.push(n);
      }
    // A dot keeps its button while it is shown, so a tap can't land on another one.
    const left = new Set(placed.map((n) => n.it));
    for (const b of pool) {
      const it = dotOf.get(b);
      if (it && !left.delete(it)) dotOf.delete(b);
    }
    for (const n of placed) {
      let b = pool.find((q) => dotOf.get(q) === n.it) ?? pool.find((q) => !dotOf.has(q));
      if (!b) {
        const fresh = make("button", "ifc-dot", "", layer);
        fresh.onclick = () => {
          const it = dotOf.get(fresh);
          if (it) toggle(it);
        };
        pool.push((b = fresh));
      }
      dotOf.set(b, n.it);
      b.style.transform = `translate(${Math.round(n.x)}px,${Math.round(n.y)}px) translate(-50%,-50%)`;
      const cls = `ifc-dot${n.it.goal ? " open" : ""}${n.it === aimed ? " aimed" : ""}`;
      if (b.className !== cls) b.className = cls;
      if (b.title !== what(n.it)) {
        b.title = what(n.it);
        b.setAttribute("aria-label", b.title);
      }
    }
    for (const b of pool) show(b, dotOf.has(b));
  }
  function drawButton() {
    const text = on && aimed ? what(aimed) : "";
    show(button, !!text);
    if (text) write(button, keyboard && walking ? `${text}  ·  E` : text);
  }
  function drawBar() {
    const can = queue.length || near.filter((n) => n.seen && n.on && !n.it.goal).length;
    const open = openOnes().length;
    write(openBtn, `Open all ${can}`);
    write(shutBtn, `Close all ${open}`);
    show(openBtn, can > 1);
    show(shutBtn, open > 0);
    show(panel, on && (open > 0 || near.some((n) => n.seen)));
  }
  // What is in the drawer opened last.
  function drawPanel() {
    list.replaceChildren();
    const it = last;
    if (!it || it.move.kind !== "slide") return;
    const head = make("div", "ifc-inside-head", "", list);
    make("span", "", it.name, head);
    if (!it.inside.length) make("small", "ifc-inside-none", "Empty", head);
    let lit: HTMLElement | null = null;
    for (const g of it.inside) {
      const row = make("button", "ifc-inside-row", "", list);
      row.title = "Highlight";
      make("span", "", g.label, row);
      if (g.ids.length > 1) make("small", "", `× ${g.ids.length}`, row);
      row.onclick = () => {
        const off = lit === row;
        lit?.classList.remove("on");
        lit = off ? null : row;
        lit?.classList.add("on");
        deps.highlight(off ? null : new Set(g.ids));
      };
    }
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.code !== "KeyE" || !walking || e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.shiftKey) shutAll();
      else if (aimed) toggle(aimed);
    },
    { signal },
  );

  let on = false; // Walk or Fly
  let walking = false;
  let prev = performance.now();

  return {
    // The drawer or shutter an object belongs to, or null.
    keyOf: (id: number): number | null => {
      ensure();
      return owner.get(id)?.key ?? null;
    },
    toggleAt(id: number) {
      const it = owner.get(id);
      if (it) toggle(it);
    },
    closeAll,
    passable: loose as ReadonlySet<number>,
    // Call every frame, before the render.
    update(enabled: boolean, walk: boolean) {
      const now = performance.now();
      const dt = clamp((now - prev) / 1000, 0, 0.1);
      prev = now;
      on = enabled;
      walking = enabled && walk;

      if (queue.length && now >= queueAt) {
        set(queue.shift()!, 1);
        queueAt = now + ONE_BY_ONE_MS;
      }
      const moving = items?.filter((it) => it.t !== it.goal) ?? [];
      if (moving.length) {
        for (const it of moving) {
          it.t = clamp(it.t + ((it.goal ? 1 : -1) * dt) / MOVE_S, 0, 1);
          if (!place(it, ease(it.t))) {
            deps.say("This one can't be moved");
            it.t = it.goal;
          }
        }
        upload();
        const done = moving.filter((it) => it.t === it.goal);
        done.forEach(settled);
        if (done.length) recheck(); // an open leaf may hide others, or uncover them
      }

      if (enabled) {
        look();
        if (!moving.length && !queue.length) check(now); // the ray index is refreshed when the movement ends
        face();
        if (last) {
          const eye = toV3(camera.getPosition());
          const m = markOf(last);
          if (!eye || Math.hypot(eye.x - m.x, eye.y - m.y, eye.z - m.z) > CARD_REACH) {
            last = null; // it stays open; only its list goes
            deps.highlight(null);
            drawPanel();
          }
        }
      } else {
        near = [];
        aimed = null;
      }
      drawDots();
      drawButton();
      drawBar();
    },
  };
}
