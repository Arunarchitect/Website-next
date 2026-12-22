// Drawers and cupboard shutters that open in Walk and Fly.
// Double-tap one, aim at it and press the button, or press E in Walk. The same again closes it.
//   Drawer:  an assembly (IfcRelAggregates) with "drawer" in its name or type. Slides out with
//            everything in it: its own parts, and loose objects lying inside the box.
//   Shutter: a furniture part with "shutter" or "door" in its name. Swings on the side away from its handle.
// Builds its own DOM, like explain.ts. Call update() every frame, before the render.
import { extractRelationshipsOnDemand } from "@ifc-lite/parser";
import type { IfcDataStore } from "@ifc-lite/parser";
import type { Renderer } from "@ifc-lite/renderer";
import { kindOf } from "./labels";
import { add, asBox, centerOf, clamp, dot, idsOfTypes, mul, norm, sub, toV3, typeNameOf } from "./ifc-utils";
import type { Box, V3 } from "./ifc-utils";
import { sceneSource } from "./walk";
import type { SceneLike } from "./walk";

// ---------- Tuning ----------
const REACH = 2.5; // metres; the button appears this close to a drawer or shutter
const CARD_REACH = 5; // metres; the contents card goes away when you walk further off
const PULL = 0.85; // how far a drawer comes out, as a part of its depth
const MAX_PULL = 0.6; // metres
const SWING = (95 * Math.PI) / 180; // how far a shutter opens
const MOVE_S = 0.45; // seconds to open or close
const AIM_MS = 140; // time between checks of what you aim at
const LOOSE = 0.02; // metres a loose object may stick out of the drawer's box

// ---------- Names ----------
const DRAWER = /drawer/i;
const SHUTTER = /shutter|\bdoors?\b/i;
const FRONT = /front|\bface\b/i;
const INNER = /inner|\bback\b/i; // "Drawer Inner Front" is part of the box
const FITTING = /handle|knob|\bpull\b|runner|channel|hinge|slider/i;
const HANDLE = /handle|knob|\bpull\b/i;
const BOARD = /SYSTEMFURNITUREELEMENT|PLATE|MEMBER|FASTENER/i; // classes the box itself is made of

type Move = { kind: "slide"; by: V3 } | { kind: "swing"; pivot: V3; angle: number };
type Item = {
  key: number; // assembly or shutter id
  name: string; // "Drawer", "Cupboard"
  ids: number[]; // everything that moves
  inside: { label: string; ids: number[] }[];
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
      move: { kind: "slide", by: mul(n, out * Math.min(MAX_PULL, (hi - lo) * PULL)) },
      t: 0,
      goal: 0,
      at: 0,
    };
  }

  function readShutter(id: number, handles: number[]): Item | null {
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
    if (!grip && !whole) return null; // no way to tell which side is the front
    // Outwards is where the handle is, else away from the middle of the cupboard.
    const out = (grip ? dot(grip, n) - mid.n : mid.n - dot(centerOf(whole!), n)) >= 0 ? 1 : -1;
    // Hinged away from the handle, else on the side nearest the end of the cupboard.
    const hinge = (grip ? dot(grip, side) < mid.s : mid.s > dot(centerOf(whole!), side)) ? shi : slo;
    const face = out > 0 ? nhi : nlo;
    const pivot = add(add(mul(side, hinge), mul(n, face)), { x: 0, y: own.min.y, z: 0 });
    const leaf = mul(side, hinge === shi ? -1 : 1); // from the hinge to the free edge
    const front = mul(n, out);
    return {
      key: id,
      name: "Shutter",
      ids: [id, ...grips],
      inside: [],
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
      const s = readShutter(id, handles);
      if (s) found.push(s);
    }
    for (const s of found) s.ids.forEach((id) => taken.add(id));

    // Things placed in a drawer without being made part of it.
    const drawers = found.filter((d) => d.move.kind === "slide").map((d) => ({ d, box: union(d.ids) }));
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
        if (!home || BOARD.test(typeNameOf(store, id)) || isFitting(id)) continue;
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

  let last: Item | null = null; // the one on the contents card
  function toggle(it: Item) {
    it.goal = it.goal ? 0 : 1;
    if (it.goal) {
      it.ids.forEach((id) => loose.add(id));
      deps.onMoved();
      last = it;
    } else if (last === it) last = null;
    deps.highlight(null);
    drawCard();
  }

  // Everything shut at once, without the movement: for a change of mode, drawings and PDFs.
  function closeAll() {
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
    drawCard();
  }

  // ---------- Aim ----------
  let aimed: Item | null = null;
  let aimAt = 0;
  function rayBox(o: V3, d: V3, b: Box): number {
    let near = 0;
    let far = Infinity;
    for (const k of ["x", "y", "z"] as const) {
      const a = (b.min[k] - o[k]) / (d[k] || 1e-9);
      const c = (b.max[k] - o[k]) / (d[k] || 1e-9);
      near = Math.max(near, Math.min(a, c));
      far = Math.min(far, Math.max(a, c));
    }
    return near <= far ? near : Infinity;
  }
  function aim(now: number) {
    if (now < aimAt) return;
    aimAt = now + AIM_MS;
    const eye = toV3(camera.getPosition());
    const to = toV3(camera.getTarget());
    if (!eye || !to) return;
    const dir = norm(sub(to, eye));
    // Cheap test first: most of the time nothing that opens is near.
    const near = ensure().some((it) => {
      const b = union(it.ids);
      return !!b && rayBox(eye, dir, b) <= REACH;
    });
    if (!near) return setAimed(null);
    // Something may stand in front of it, so ask what is really at the crosshair. Not renderer.pick():
    // called this often, it clashes with the selection highlight ("buffer used while destroyed").
    const hit = renderer.raycastScene(canvas.clientWidth / 2, canvas.clientHeight / 2, deps.view())?.intersection;
    const it = hit ? owner.get(hit.expressId) : undefined;
    const p = hit && toV3(hit.point);
    setAimed(it && p && Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) <= REACH ? it : null);
  }

  // ---------- DOM ----------
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ifc-openbtn ifc-glass";
  button.style.display = "none";
  button.onclick = () => aimed && toggle(aimed);
  const cross = document.createElement("div");
  cross.className = "ifc-cross ifc-opencross";
  cross.style.display = "none";
  const card = document.createElement("div");
  card.className = "ifc-inside ifc-glass";
  card.style.display = "none";
  host.append(cross, button, card);
  signal.addEventListener("abort", () => {
    button.remove();
    cross.remove();
    card.remove();
  });
  const keyboard = window.matchMedia("(pointer: fine)").matches;

  function setAimed(it: Item | null) {
    aimed = it;
    drawButton();
  }
  let buttonText = "";
  function drawButton() {
    const text = aimed && on ? `${aimed.goal ? "Close" : "Open"} ${aimed.move.kind === "slide" ? "drawer" : "shutter"}` : "";
    if (text === buttonText) return;
    buttonText = text;
    button.textContent = text && keyboard && walking ? `${text}  ·  E` : text;
    button.style.display = cross.style.display = text ? "" : "none";
  }
  // Text nodes only, never innerHTML: the names come from the IFC file.
  function drawCard() {
    card.replaceChildren();
    const it = last;
    if (!it || it.move.kind !== "slide") {
      card.style.display = "none";
      return;
    }
    const make = (tag: string, cls: string, text: string, to: HTMLElement) => {
      const el = document.createElement(tag);
      el.className = cls;
      el.textContent = text;
      to.appendChild(el);
      return el;
    };
    const head = document.createElement("div");
    head.className = "ifc-inside-head";
    make("span", "", it.name, head);
    const shut = make("button", "ifc-act", "Close", head) as HTMLButtonElement;
    shut.type = "button";
    shut.onclick = () => toggle(it);
    card.append(head);
    if (!it.inside.length) make("div", "ifc-inside-none", "Nothing modelled inside", card);
    let lit: HTMLElement | null = null;
    for (const g of it.inside) {
      const row = make("button", "ifc-inside-row", "", card) as HTMLButtonElement;
      row.type = "button";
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
    card.style.display = "";
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.code !== "KeyE" || !walking || !on || !aimed || e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      toggle(aimed);
      drawButton();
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
        for (const it of moving) if (it.t === it.goal) settled(it);
      }

      if (!enabled) {
        if (aimed) setAimed(null);
        return;
      }
      if (!moving.length) aim(now); // the ray index is refreshed when the movement ends
      drawButton();
      if (last) {
        const eye = toV3(camera.getPosition());
        const b = union(last.ids);
        const far = !eye || !b || Math.hypot(...(["x", "y", "z"] as const).map((k) => eye[k] - centerOf(b)[k])) > CARD_REACH;
        if (far) {
          last = null; // it stays open; only the card goes
          deps.highlight(null);
          drawCard();
        }
      }
    },
  };
}
