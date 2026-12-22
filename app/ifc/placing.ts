// Places label cards beside the object they describe, never on top of it.
// Shared by Explain, Identify and the electrical labels.
import type { Renderer } from "@ifc-lite/renderer";
import { clamp } from "./ifc-utils";
import type { Box } from "./ifc-utils";

export type Rect = { x: number; y: number; w: number; h: number };
type Camera = ReturnType<Renderer["getCamera"]>;
type Point = { x: number; y: number };

const PAD = 5; // px kept free around the object
const TOO_BIG = 0.4; // an object filling more of the screen than this cannot be kept clear entirely
const CLEAR = 90; // px kept clear around the dot of such an object

export const overlap = (a: Rect, b: Rect, gap = 0) =>
  a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
const covered = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

// The part of the screen a card must leave free for this object.
export function keepClear(camera: Camera, box: Box | null, dot: Point, w: number, h: number): Rect {
  const around = (size: number): Rect => ({ x: dot.x - size / 2, y: dot.y - size / 2, w: size, h: size });
  if (!box) return around(CLEAR / 2);
  let x0 = dot.x;
  let x1 = dot.x;
  let y0 = dot.y;
  let y1 = dot.y;
  for (let i = 0; i < 8; i++) {
    const s = camera.projectToScreen(
      { x: i & 1 ? box.max.x : box.min.x, y: i & 2 ? box.max.y : box.min.y, z: i & 4 ? box.max.z : box.min.z },
      w,
      h,
    );
    if (!s) return around(CLEAR); // reaches behind you: a wall or floor you stand at
    x0 = Math.min(x0, s.x);
    x1 = Math.max(x1, s.x);
    y0 = Math.min(y0, s.y);
    y1 = Math.max(y1, s.y);
  }
  x0 = clamp(x0 - PAD, 0, w);
  x1 = clamp(x1 + PAD, 0, w);
  y0 = clamp(y0 - PAD, 0, h);
  y1 = clamp(y1 + PAD, 0, h);
  return (x1 - x0) * (y1 - y0) > TOO_BIG * w * h ? around(CLEAR) : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// Set on the viewer while a photo is being saved: the view then is the picture, without buttons.
export const SHOOTING = "ifc-shooting";
export const isShooting = (host: HTMLElement) => host.classList.contains(SHOOTING);

// Where cards may go: the picture while it is saved, its frame while the Photo tool is open,
// else the whole view.
export function cardArea(host: HTMLElement, whole: Rect, w: number, h: number): Rect {
  if (isShooting(host)) return { x: 8, y: 8, w: w - 16, h: h - 16 };
  const frame = host.querySelector<HTMLElement>(".ifc-photo-frame");
  if (!frame?.offsetWidth) return whole;
  return { x: frame.offsetLeft + 4, y: frame.offsetTop + 4, w: frame.offsetWidth - 8, h: frame.offsetHeight - 8 };
}
// On-screen controls that cards must not cover. Not part of a photo, so then there are none.
export function controlRects(host: HTMLElement, canvas: HTMLElement, controls: string): Rect[] {
  if (isShooting(host)) return [];
  const origin = canvas.getBoundingClientRect();
  return [...(host.parentElement ?? host).querySelectorAll(controls)].flatMap((el) => {
    const r = el.getBoundingClientRect();
    return r.width ? [{ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height }] : [];
  });
}
export const inside = (r: Rect, area: Rect) =>
  r.x >= area.x && r.y >= area.y && r.x + r.w <= area.x + area.w && r.y + r.h <= area.y + area.h;

// Where a card may sit around the object: side, then distance in px. The first free one wins.
export const SPOTS: [number, number, number][] = [14, 40, 80].flatMap((d) =>
  [
    [0, -1],
    [1, -1],
    [-1, -1],
    [1, 0],
    [-1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => [sx, sy, d] as [number, number, number]),
);
export function spotRect(k: number, keep: Rect, cw: number, ch: number): Rect {
  const [sx, sy, d] = SPOTS[k];
  const mid = sx === 0;
  return {
    x: mid ? keep.x + keep.w / 2 - cw / 2 : sx > 0 ? keep.x + keep.w + d : keep.x - d - cw,
    y: sy === 0 ? keep.y + keep.h / 2 - ch / 2 : sy < 0 ? keep.y - (mid ? d : 0) - ch : keep.y + keep.h + (mid ? d : 0),
    w: cw,
    h: ch,
  };
}

// For a card that has to be shown: the free place nearest to its dot, else the one hiding least.
export function searchPlace(
  area: Rect, // where cards may go
  dot: Point,
  keep: Rect,
  cw: number,
  ch: number,
  free: (r: Rect) => boolean,
): Rect {
  let best: Rect | null = null;
  let bestCost = Infinity;
  const maxX = Math.max(area.x, area.x + area.w - cw);
  const maxY = Math.max(area.y, area.y + area.h - ch);
  for (let y = area.y; ; y = Math.min(y + 16, maxY)) {
    for (let x = area.x; ; x = Math.min(x + 16, maxX)) {
      const r = { x, y, w: cw, h: ch };
      const cost = Math.hypot(x + cw / 2 - dot.x, y + ch / 2 - dot.y) + (free(r) ? 0 : 1e4) + covered(r, keep) * 1e3;
      if (cost < bestCost) {
        bestCost = cost;
        best = r;
      }
      if (x >= maxX) break;
    }
    if (y >= maxY) break;
  }
  return best!;
}

