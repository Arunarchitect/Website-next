// Electrician's sheets on A3: cover with legend and quantities, a key plan per floor, then for every
// room a flat colour picture of the ceiling and of each wall, with the notes right under it. Or, in the
// perspective set, a view from above and a wide view towards each wall, with the notes beside it.
import type { jsPDF } from "jspdf";
import { dot, planAxes, unit } from "./elevations";
import type { CeilingPoint, ElecSheets, P2, Piece, Point, Room, Wall } from "./elevations";
import { between, drawPicture, drawView, insidePolygon, seeAt } from "./elecPicture";
import type { Camera, Picture, V3N } from "./elecPicture";
import { LINEAR, LINEAR_KINDS, linearIn, linearRows, linearTotal, linearTypes, metres } from "./linear";
import type { LinearKind, LinearSum } from "./linear";

// ---------- Tuning ----------
const W = 420; // A3 landscape, mm
const H = 297;
const M = 10;
const FOOT = 11;
const LEFT = 138; // width of the plan and list column
const SCALES = [20, 25, 30, 40, 50, 75, 100, 150];
const PX = 6; // picture pixels per mm of paper (about 150 dpi)
const CARD = 54; // narrowest note, mm
const FLOOR_SCALES = [50, 75, 100, 125, 150, 200, 250, 500];

type Rgb = [number, number, number];
const INK: Rgb = [20, 20, 20];
const GREY: Rgb = [120, 120, 120];
const PALE: Rgb = [205, 205, 205];
const COLOR: Record<Point["kind"] | "strip" | "socket", Rgb> = {
  board: [21, 82, 173],
  socket: [190, 30, 45],
  light: [176, 104, 0],
  strip: [176, 104, 0], // long lights that are not strip or track; those have LINEAR
  fan: [15, 118, 84],
  equipment: [105, 60, 150],
};
export type PdfOptions = {
  title: string;
  date: string;
  style: "flat" | "perspective";
  rooms?: Set<number>; // ids of the rooms to draw; all when left out
  lengths: boolean; // write the lengths of strip and track lights, and add a sheet with them by room
  blankWalls: boolean; // flat set: also draw walls without electrical points
  piecesOf: (id: number) => Iterable<Piece> | undefined;
  jpeg?: (p: Picture) => string; // data URL; only needed outside a browser
  progress?: (done: number, all: number) => void;
};
type Box = { x: number; y: number; w: number; h: number };
const hits = (a: Box, b: Box, g = 0.6) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;
const mm = (v: number) => String(Math.round(v * 1000));
const signed = (v: number) => `${v < -0.0005 ? "-" : "+"}${Math.abs(Math.round(v * 1000))}`;
// The built-in PDF fonts know Latin letters only.
const clean = (s: string) =>
  s
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();

// Same tag and comment on one board: one line with a count.
const modules = (p: Point) => {
  const rows = new Map<string, { tag: string; note: string; n: number }>();
  for (const f of p.items) {
    const k = `${f.tag}|${f.comment}`;
    const r = rows.get(k);
    if (r) r.n++;
    else rows.set(k, { tag: f.tag, note: f.comment, n: 1 });
  }
  return [...rows.values()].map((r) => ({ tag: `${r.tag}${r.n > 1 ? ` x${r.n}` : ""}`, note: r.note }));
};
const linesOf = (p: Point) => modules(p).map((r) => `${r.tag}${r.note ? ` - ${r.note}` : ""}`);

function jpeg(p: Picture): string {
  const c = document.createElement("canvas");
  c.width = p.width;
  c.height = p.height;
  c.getContext("2d")!.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0);
  return c.toDataURL("image/jpeg", 0.88);
}

export async function elecPdf(s: ElecSheets, o: PdfOptions): Promise<jsPDF> {
  const { jsPDF: Pdf } = await import("jspdf");
  const doc = new Pdf({ unit: "mm", format: "a3", orientation: "landscape", compress: true });

  const chosen = s.rooms.filter((r) => !o.rooms || o.rooms.has(r.id));
  const isChosen = (id: number) => !o.rooms || o.rooms.has(id);

  // ---------- Pen ----------
  const stroke = (c: Rgb, w: number, dash: number[] = []) => {
    doc.setDrawColor(...c);
    doc.setLineWidth(w);
    doc.setLineDashPattern(dash, 0);
  };
  const line = (x0: number, y0: number, x1: number, y1: number) => doc.line(x0, y0, x1, y1);
  const poly = (pts: P2[], style: "S" | "F" | "FD") => {
    if (pts.length < 2) return;
    doc.lines(
      pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]),
      pts[0][0],
      pts[0][1],
      [1, 1],
      style,
      true,
    );
  };
  const font = (size: number, bold = false, c: Rgb = INK) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(...c);
  };
  const say = (t: string, x: number, y: number, align: "left" | "center" | "right" = "left") => doc.text(clean(t), x, y, { align });
  const width = (t: string) => doc.getTextWidth(clean(t));
  // Reads upwards; x is the middle of the letters, y the bottom end.
  const upright = (t: string, x: number, y: number, size: number) => doc.text(clean(t), x + size * 0.125, y, { angle: 90 });
  const wrap = (t: string, w: number) => doc.splitTextToSize(clean(t), w) as string[];

  function frame(title: string, right: string) {
    stroke(INK, 0.35);
    doc.rect(M, M, W - 2 * M, H - 2 * M);
    line(M, H - M - FOOT, W - M, H - M - FOOT);
    font(13, true);
    say(title, M + 4, H - M - 3.6);
    font(8, false, GREY);
    say(right, W / 2 + 10, H - M - 4, "center");
  }
  const page = (title: string, right: string) => {
    doc.addPage("a3", "landscape");
    frame(title, right);
  };

  const picture = (q: Picture, x: number, y: number, w: number, h: number) =>
    doc.addImage((o.jpeg ?? jpeg)(q), "JPEG", x, y, w, h);
  // Furniture and the like in front of the switches, sockets and lights of a wall. `from` is where
  // each place is looked at from.
  const inFront = (r: Room, w: Wall, ids: number[], from: (at: V3N) => V3N): Set<number> => {
    const points = on(r, w).filter((p) => p.kind !== "equipment");
    const own = new Set(r.points.flatMap((p) => (p.kind === "equipment" ? [] : p.items.map((f) => f.id))));
    const sight = points.flatMap((p) => {
      const off = dot([p.at[0] - w.a[0], p.at[1] - w.a[1]], w.n); // how far the plate is from the wall line
      return p.rects.flatMap((q) =>
        [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].map(([u, v]): [V3N, V3N] => {
          const s = q.s0 + (q.s1 - q.s0) * u;
          const at: V3N = [w.a[0] + w.t[0] * s + w.n[0] * off, w.a[1] + w.t[1] * s + w.n[1] * off, r.ffl + q.h0 + (q.h1 - q.h0) * v];
          return [from(at), at];
        }),
      );
    });
    return sight.length ? between(items(ids.filter((id) => !r.structure.has(id) && !own.has(id))), sight) : new Set();
  };
  const items = (ids: number[]) => ids.map((id) => ({ id, pieces: o.piecesOf(id) ?? [] }));
  // Text on a picture: on a white patch, so it reads on any colour.
  const patch = (t: string, x: number, y: number, size: number, c: Rgb, turned = false) => {
    font(size, true, c);
    const w = width(t);
    doc.setFillColor(255, 255, 255);
    if (turned) {
      doc.rect(x - size * 0.2, y - w / 2 - 0.5, size * 0.4, w + 1, "F");
      upright(t, x, y + w / 2, size);
    } else {
      doc.rect(x - w / 2 - 0.5, y - size * 0.2, w + 1, size * 0.4, "F");
      say(t, x, y + size * 0.125, "center");
    }
  };
  // Dimension line with arrow heads.
  const arrow = (x0: number, y0: number, x1: number, y1: number, c: Rgb) => {
    stroke(c, 0.25);
    line(x0, y0, x1, y1);
    const u = unit([x1 - x0, y1 - y0]);
    doc.setFillColor(...c);
    for (const [x, y, s] of [[x0, y0, 1], [x1, y1, -1]])
      doc.triangle(x, y, x + (u[0] * 1.6 - u[1] * 0.5) * s, y + (u[1] * 1.6 + u[0] * 0.5) * s, x + (u[0] * 1.6 + u[1] * 0.5) * s, y + (u[1] * 1.6 - u[0] * 0.5) * s, "F");
  };

  // ---------- Symbols ----------
  function balloon(no: string, x: number, y: number, c: Rgb, r = 2.1) {
    doc.setFillColor(...c);
    font(no.length > 2 ? 5 : 6.2, true, [255, 255, 255]);
    const w = Math.max(2 * r, width(no) + 1.6);
    doc.roundedRect(x - w / 2, y - r, w, 2 * r, r, r, "F");
    say(no, x, y + (no.length > 2 ? 0.65 : 0.8), "center");
  }
  // Strip and track lights have a colour and line of their own; see the legend.
  const tint = (c: CeilingPoint): Rgb => (c.run ? LINEAR[c.run.kind].rgb : COLOR[c.kind]);
  function runLine(kind: LinearKind, a: P2, b: P2, k = 1) {
    const { rgb, dash, width: w } = LINEAR[kind];
    doc.setLineCap("butt");
    stroke([255, 255, 255], (w + 0.5) * k);
    line(...a, ...b);
    stroke(rgb, w * k, dash);
    line(...a, ...b);
    doc.setLineDashPattern([], 0);
  }
  // The length on the line itself, where nothing else is written. Short ones are only in the lists.
  function runLength(value: number, sure: boolean, kind: LinearKind, a: P2, b: P2, taken: Box[], size = 6.3) {
    const t = `${sure ? "" : "~"}${metres(value)}`;
    font(size, true);
    const w = width(t) + 1.4;
    const h = size * 0.42;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    if (Math.hypot(dx, dy) < w + 3) return;
    const turned = Math.abs(dy) > Math.abs(dx);
    for (const k of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
      const [x, y] = [a[0] + dx * k, a[1] + dy * k];
      const q: Box = turned ? { x: x - h / 2, y: y - w / 2, w: h, h: w } : { x: x - w / 2, y: y - h / 2, w, h };
      if (taken.some((v) => hits(q, v, 0.2))) continue;
      patch(t, x, y, size, LINEAR[kind].rgb, turned);
      taken.push(q);
      return;
    }
  }
  // Legend on one line: a sample, the name, and how much of it there is here.
  function lineKey(sum: LinearSum, x: number, y: number, most = Infinity): number {
    const x0 = x;
    for (const k of LINEAR_KINDS) {
      if (!sum[k].n) continue;
      const t = `${LINEAR[k].label}${o.lengths ? ` ${metres(sum[k].length)}` : ""}`;
      font(7, true, LINEAR[k].rgb);
      const w = 10 + width(t) + 5;
      if (x > x0 && x + w > x0 + most) [x, y] = [x0, y + 3.8];
      runLine(k, [x, y - 0.9], [x + 8.5, y - 0.9]);
      font(7, true, LINEAR[k].rgb);
      say(t, x + 10, y);
      x += w;
    }
    return y;
  }
  const hasRuns = (sum: LinearSum) => LINEAR_KINDS.some((k) => sum[k].n);
  const colorOf = (p: Point): Rgb => (p.kind === "board" && p.items.every((f) => f.kind === "sockets") ? COLOR.socket : COLOR[p.kind]);

  function ceilingSymbol(c: CeilingPoint, to: (p: P2) => P2) {
    const col = tint(c);
    const [x, y] = to(c.at);
    if (c.run?.parts.length) {
      for (const [a, b] of c.run.parts) runLine(c.run.kind, to(a), to(b));
    } else if (c.kind === "strip") {
      doc.setFillColor(...col);
      stroke(col, 0.45, [1.6, 0.9]);
      poly(c.poly.map(to), "S");
    } else if (c.kind === "light") {
      stroke(col, 0.35);
      doc.setFillColor(255, 255, 255);
      doc.circle(x, y, 1.5, "FD");
      line(x - 1.06, y - 1.06, x + 1.06, y + 1.06);
      line(x - 1.06, y + 1.06, x + 1.06, y - 1.06);
    } else {
      stroke(col, 0.3);
      const across = c.poly.map(to).map((p) => Math.hypot(p[0] - x, p[1] - y));
      if (c.kind === "fan") doc.circle(x, y, Math.max(1.6, ...across), "S");
      else poly(c.poly.map(to), "S");
      if (c.kind === "fan") {
        line(x - 1.6, y, x + 1.6, y);
        line(x, y - 1.6, x, y + 1.6);
      }
    }
  }

  // Places a label near (x, y) where nothing else is; returns its middle.
  function free(x: number, y: number, w: number, h: number, taken: Box[], area: Box): Box {
    let best: Box | null = null;
    for (let r = 3.4; r < 40 && !best; r += 1.6)
      for (const a of [270, 90, 0, 180, 315, 225, 45, 135]) {
        const c = Math.cos((a * Math.PI) / 180);
        const d = Math.sin((a * Math.PI) / 180);
        const b = { x: x + c * (r + w / 2 - 1.5) - w / 2, y: y + d * (r + h / 2 - 1.5) - h / 2, w, h };
        const inside = b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h;
        if (inside && !taken.some((t) => hits(b, t))) {
          best = b;
          break;
        }
      }
    const b = best ?? { x: x + 3, y: y - 3 - h, w, h };
    taken.push(b);
    return b;
  }
  const leader = (b: Box, x: number, y: number, c: Rgb) => {
    stroke(c, 0.18);
    line(x, y, Math.max(b.x, Math.min(b.x + b.w, x)), Math.max(b.y, Math.min(b.y + b.h, y)));
  };

  // Running dimensions: every value is measured from the same zero, so errors do not add up.
  function running(values: { at: number; v: number }[], zero: number, y: number, from: number) {
    const list = [...values].sort((a, b) => a.at - b.at).filter((q, i, l) => !i || Math.abs(q.at - l[i - 1].at) > 0.12);
    if (!list.length) return;
    const gap = 2.7;
    const x = list.map((q) => q.at);
    // Push apart, then pull the row back so it stays centred on the points.
    for (let k = 0; k < 60; k++)
      for (let i = 1; i < x.length; i++) {
        const d = gap - (x[i] - x[i - 1]);
        if (d > 0) {
          x[i - 1] -= d / 2;
          x[i] += d / 2;
        }
      }
    stroke(GREY, 0.13);
    list.forEach((q, i) => {
      line(q.at, from, q.at, y);
      line(q.at, y, x[i], y + 2.2);
      font(6.3);
      upright(mm(q.v), x[i], y + 2.8 + width(mm(q.v)), 6.3);
    });
    const ends = [zero, ...list.map((q) => q.at)];
    stroke(GREY, 0.18);
    line(Math.min(...ends), y, Math.max(...ends), y);
    for (const q of list) line(q.at - 0.6, y + 0.6, q.at + 0.6, y - 0.6);
    doc.setFillColor(...INK);
    doc.circle(zero, y, 0.7, "F");
  }

  const size2 = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const longestOf = (c: CeilingPoint): [P2, P2] => [...c.run!.parts].sort((p, q) => size2(...q) - size2(...p))[0];

  // ---------- Plan of one room ----------
  function roomPlan(r: Room, area: Box) {
    const { ex, ey } = planAxes(r);
    const q = r.outline.map((p): P2 => [dot(p, ex), dot(p, ey)]);
    const lo: P2 = [Math.min(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1]))];
    const hi: P2 = [Math.max(...q.map((p) => p[0])), Math.max(...q.map((p) => p[1]))];
    const pad = { l: 17, r: 9, t: 13, b: 17 };
    const den =
      [20, ...FLOOR_SCALES].sort((a, b) => a - b).find((d) => ((hi[0] - lo[0]) * 1000) / d <= area.w - pad.l - pad.r && ((hi[1] - lo[1]) * 1000) / d <= area.h - pad.t - pad.b) ?? 500;
    const k = 1000 / den;
    const x0 = area.x + pad.l + (area.w - pad.l - pad.r - (hi[0] - lo[0]) * k) / 2;
    const y1 = area.y + pad.t + (hi[1] - lo[1]) * k;
    const to = (p: P2): P2 => [x0 + (dot(p, ex) - lo[0]) * k, y1 - (dot(p, ey) - lo[1]) * k];
    const bounds: Box = { x: x0, y: area.y + pad.t, w: (hi[0] - lo[0]) * k, h: (hi[1] - lo[1]) * k };

    font(8, true);
    say(`Ceiling  1:${den}`, area.x, area.y + 3);
    font(6.5, false, GREY);
    say("Laid over the floor plan: left here is left when you look at the plan", area.x + 24, area.y + 3);
    if (r.overhead.length) {
      const [w, h] = [hi[0] - lo[0], hi[1] - lo[1]];
      // Seen from below but not mirrored, so it matches the plan and the wall letters.
      const flat = (x: number, y: number, z: number): [number, number, number] => [dot([x, y], ex) - lo[0], dot([x, y], ey) - lo[1], z];
      picture(drawPicture(items(r.overhead), flat, w, h, PX * k, insidePolygon(q.map((p): P2 => [p[0] - lo[0], p[1] - lo[1]]))), bounds.x, bounds.y, bounds.w, bounds.h);
    }
    const taken: Box[] = [];
    const letters: { name: string; at: P2 }[] = [];
    for (const w of r.walls) {
      const p = (s: number, out = 0): P2 => to([w.a[0] + w.t[0] * s + w.n[0] * out, w.a[1] + w.t[1] * s + w.n[1] * out]);
      stroke(PALE, 0.3, [1.5, 1]);
      line(...p(0), ...p(w.length));
      stroke(INK, 0.6);
      for (const [a, b] of w.built) line(...p(a), ...p(b));
      for (const g of w.openings) {
        stroke([255, 255, 255], 0.9);
        line(...p(g.s0), ...p(g.s1));
        stroke(GREY, 0.25);
        line(...p(g.s0), ...p(g.s1));
        if (g.kind === "window") line(...p(g.s0, 0.06), ...p(g.s1, 0.06));
        else for (const e of [g.s0, g.s1]) line(...p(e, -0.05), ...p(e, 0.08));
      }
      const c = p(w.length / 2);
      const n: P2 = [dot(w.n, ex), -dot(w.n, ey)];
      if (w.length > 0.35 || hasPoints(r, w)) {
        const at: P2 = [c[0] + n[0] * 4, c[1] + n[1] * 4];
        letters.push({ name: w.name, at });
        taken.push({ x: at[0] - 2.2, y: at[1] - 2.2, w: 4.4, h: 4.4 });
      }
    }
    // Strips that run on into the next room stop just outside this one.
    const hold = ([x, y]: P2): P2 => [Math.max(bounds.x - 3, Math.min(bounds.x + bounds.w + 3, x)), Math.max(bounds.y - 3, Math.min(bounds.y + bounds.h + 3, y))];
    const middle = (c: CeilingPoint): P2 => {
      if (c.kind !== "strip") return to(c.at);
      // The number sits off the middle, which is for the length.
      if (c.run?.parts.length) {
        const [a, b] = longestOf(c).map(to);
        return [a[0] + (b[0] - a[0]) * 0.12, a[1] + (b[1] - a[1]) * 0.12];
      }
      const q = c.poly.map((p) => hold(to(p)));
      const mid = (i: 0 | 1) => (Math.min(...q.map((p) => p[i])) + Math.max(...q.map((p) => p[i]))) / 2;
      return [mid(0), mid(1)];
    };
    for (const c of [...r.ceiling].sort((a, b) => Number(b.kind === "strip") - Number(a.kind === "strip"))) ceilingSymbol(c, c.kind === "strip" ? (p) => hold(to(p)) : to);
    const marks = [
      ...r.ceiling.map((c) => ({ no: c.no, at: middle(c), col: tint(c) })),
      ...r.points.filter((p) => p.wall < 0).map((p) => ({ no: p.no, at: to(p.at), col: colorOf(p) })),
    ];
    marks.forEach((q) => taken.push({ x: q.at[0] - 1.2, y: q.at[1] - 1.2, w: 2.4, h: 2.4 }));
    if (o.lengths)
      for (const c of r.ceiling) for (const [a, b] of c.run?.parts ?? []) runLength(size2(a, b), c.run!.sure, c.run!.kind, to(a), to(b), taken);
    for (const p of r.points) {
      if (p.wall >= 0) continue;
      const [x, y] = to(p.at);
      doc.setFillColor(...colorOf(p));
      doc.rect(x - 0.8, y - 0.8, 1.6, 1.6, "F");
    }
    const inner = { x: area.x, y: area.y + 4, w: area.w, h: area.h - 4 };
    for (const q of marks) {
      const b = free(q.at[0], q.at[1], 5.4, 4.2, taken, inner);
      leader(b, q.at[0], q.at[1], q.col);
      balloon(q.no, b.x + b.w / 2, b.y + b.h / 2, q.col);
    }
    // Setting out of the ceiling points.
    const refX = r.refX;
    const refY = r.refY;
    const xs = refX ? r.ceiling.flatMap((c) => c.xs.map((v) => ({ at: x0 + (v - lo[0]) * k, v: Math.abs(v - refX.v) }))) : [];
    const ys = refY ? r.ceiling.flatMap((c) => c.ys.map((v) => ({ at: y1 - (v - lo[1]) * k, v: Math.abs(v - refY.v) }))) : [];
    if (refX && xs.length) {
      const zero = x0 + (refX.v - lo[0]) * k;
      running(xs, zero, bounds.y + bounds.h + 8, bounds.y + bounds.h + 0.5);
    }
    if (refY && ys.length) {
      const zero = y1 - (refY.v - lo[1]) * k;
      const x = bounds.x - 8;
      const list = ys.sort((a, b) => a.at - b.at).filter((v, i, l) => !i || Math.abs(v.at - l[i - 1].at) > 0.12);
      const y = list.map((v) => v.at);
      for (let n = 0; n < 60; n++)
        for (let i = 1; i < y.length; i++) {
          const d = 2.7 - (y[i] - y[i - 1]);
          if (d > 0) {
            y[i - 1] -= d / 2;
            y[i] += d / 2;
          }
        }
      stroke(GREY, 0.13);
      list.forEach((v, i) => {
        line(bounds.x - 0.5, v.at, x, v.at);
        line(x, v.at, x - 1.6, y[i]);
        font(6.3);
        say(mm(v.v), x - 2, y[i] + 0.8, "right");
      });
      stroke(GREY, 0.18);
      line(x, Math.min(zero, ...list.map((v) => v.at)), x, Math.max(zero, ...list.map((v) => v.at)));
      doc.setFillColor(...INK);
      doc.circle(x, zero, 0.7, "F");
    }
    for (const { name, at } of letters) {
      stroke(INK, 0.25);
      doc.setFillColor(255, 255, 255);
      doc.circle(at[0], at[1], 2.2, "FD");
      font(7, true);
      say(name, at[0], at[1] + 0.9, "center");
    }
    return bounds.y + bounds.h + 17;
  }

  // ---------- One wall ----------
  const on = (r: Room, w: Wall) => r.points.filter((p) => r.walls[p.wall] === w);
  const hasPoints = (r: Room, w: Wall) => on(r, w).some((p) => p.kind !== "equipment");
  const PAD = { l: 13, r: 5, t: 8 };
  // One line for each different distance; more than this many go on a shared line.
  const ROWS = 5;
  const stops = (r: Room, w: Wall) => {
    const list: { s: number; from: number }[] = [];
    for (const p of on(r, w)) if (p.kind !== "equipment" && !list.some((q) => Math.abs(q.s - p.s) < 0.003)) list.push(p);
    return list.sort((a, b) => a.from - b.from);
  };
  const under = (r: Room, w: Wall) => {
    const n = stops(r, w).length;
    return n ? (n > ROWS ? 15 : n * 4 + 3.5) + 6 : 7;
  };

  // Distance to the nearest door or window, unless the main distance starts at that very edge.
  const edgeOf = (r: Room, p: Point) => (p.edge && p.kind !== "equipment" && Math.abs(p.edge.s - r.walls[p.wall].datum.s) > 0.005 ? p.edge : null);
  const farLines = (r: Room, p: Point, cw: number): string[] => {
    if (p.wall < 0) return [""];
    const e = edgeOf(r, p);
    const parts = [`${mm(p.from)} from ${r.walls[p.wall].datum.label}`, ...(e ? [`${mm(e.d)} from ${e.opening.kind}`] : [])];
    font(6.4);
    return width(parts.join(", ")) < cw - 8 ? [parts.join(", ")] : parts;
  };
  // Drawn at the point itself, from its centre to the edge. `at` puts a place on the wall on the paper.
  function edgeLine(r: Room, p: Point, at: (s: number, h: number) => P2 | null, taken: Box[], area: Box) {
    const e = edgeOf(r, p);
    const a = e && at(p.s, p.h);
    const w = r.walls[p.wall];
    const b = e && at(Math.max(0.001, Math.min(w.length - 0.001, e.s)), p.h);
    if (!e || !a || !b || Math.abs(b[0] - a[0]) < 0.8) return;
    // A socket below a window: carry the window's edge down to it.
    const near = Math.max(e.opening.h0, Math.min(e.opening.h1, p.h));
    const end = near === p.h ? null : at(Math.max(0.001, Math.min(w.length - 0.001, e.s)), near);
    if (end) {
      stroke(INK, 0.15, [0.9, 0.6]);
      line(end[0], end[1], b[0], b[1]);
    }
    stroke([255, 255, 255], 0.8);
    line(a[0], a[1], b[0], b[1]);
    arrow(a[0], a[1], b[0], b[1], INK);
    const t = mm(e.d);
    font(6.8, true);
    const tw = width(t) + 1;
    const half = (Math.max(...p.rects.map((q) => q.s1)) - Math.min(...p.rects.map((q) => q.s0))) / 2;
    const side = at(p.s + (e.s > p.s ? half : -half), p.h);
    const free0 = side ? side[0] : a[0]; // between the plate and the edge
    const dir = b[0] > a[0] ? 1 : -1;
    const room = Math.abs(b[0] - free0);
    // In the gap if it fits, else just past the edge, on the door.
    let x = room > tw + 3 ? (free0 + b[0]) / 2 : b[0] + dir * (tw / 2 + 0.6);
    x = Math.max(area.x + tw / 2 + 0.3, Math.min(area.x + area.w - tw / 2 - 0.3, x));
    patch(t, x, a[1], 6.8, INK);
    taken.push({ x: x - tw / 2, y: a[1] - 1.5, w: tw, h: 3 }, { x: Math.min(a[0], b[0]), y: a[1] - 0.6, w: Math.abs(b[0] - a[0]), h: 1.2 });
  }

  // The notes of one point: what, how high, how far, and every module on it.
  type Note = { p: Point; rows: { tag: string; text: string[] }[]; h: number };
  function notesOf(r: Room, w: Wall, wide: number): { cols: number; cw: number; notes: Note[]; h: number } {
    return notesFor(r, on(r, w), wide);
  }
  function notesFor(r: Room, list: Point[], wide: number): { cols: number; cw: number; notes: Note[]; h: number } {
    const cols = Math.max(1, Math.min(list.length, Math.floor((wide + 2) / (CARD + 2))));
    const cw = Math.min(78, (wide + 2) / cols - 2);
    const notes = list.map((p): Note => {
      const rows = modules(p).map(({ tag, note }) => {
        font(6.6, true);
        const indent = Math.min(width(tag) + 1.5, cw * 0.55);
        font(6.6);
        return { tag, text: note ? wrap(note, cw - indent - 2.5) : [""] };
      });
      return { p, rows, h: 6.4 + (p.kind === "equipment" ? 0 : 0.3 + farLines(r, p, cw).length * 2.9) + rows.reduce((n, q) => n + q.text.length * 2.8, 0) + 1.2 };
    });
    let h = 0;
    for (let i = 0; i < notes.length; i += cols) h += Math.max(...notes.slice(i, i + cols).map((q) => q.h)) + 2;
    return { cols, cw, notes, h };
  }
  const innerWidth = (r: Room, w: Wall, k: number) => Math.max(w.length * k, on(r, w).length ? CARD : 26);
  const blockSize = (r: Room, w: Wall, k: number) => {
    const wide = innerWidth(r, w, k);
    return {
      w: wide + PAD.l + PAD.r,
      h: (r.top - Math.min(0, r.floor)) * k + PAD.t + under(r, w) + notesOf(r, w, wide).h + 4,
    };
  };

  function elevation(r: Room, index: number, x: number, y: number, k: number) {
    const w = r.walls[index];
    const points = on(r, w);
    const low = Math.min(0, r.floor);
    const X = (s: number) => x + PAD.l + s * k;
    const Y = (h: number) => y + PAD.t + (r.top - h) * k;
    const x0 = X(0);
    const x1 = X(w.length);
    const top = Y(r.top);
    const base = Y(low);
    font(10, true);
    say(`Wall ${w.name}`, x0, y + 4.8);
    const at = x0 + width(`Wall ${w.name}`) + 2.5;
    font(6.5, false, GREY);
    if (at + 30 < x + innerWidth(r, w, k) + PAD.l + 4) say(points.length ? "seen from inside the room" : "nothing electrical", at, y + 4.8);

    // Straight on, from inside: right along the wall, up, and nearer to you in front.
    const view = (px: number, py: number, z: number): [number, number, number] => {
      const q: P2 = [px - w.a[0], py - w.a[1]];
      return [dot(q, w.t), z - r.ffl - low, dot(q, w.n)];
    };
    const faded = inFront(r, w, w.scene, (at) => [at[0] - w.n[0] * 3, at[1] - w.n[1] * 3, at[2]]);
    picture(drawPicture(items(w.scene), view, w.length, r.top - low, PX * k, undefined, faded), x0, top, x1 - x0, base - top);
    for (const [a, b] of w.gaps)
      if ((b - a) * k > 12) {
        font(7, false, GREY);
        say("open", (X(a) + X(b)) / 2, (top + base) / 2, "center");
      }
    stroke(INK, 0.3);
    doc.rect(x0, top, x1 - x0, base - top);
    stroke(INK, 0.7);
    line(x0 - 2, Y(r.floor), x1 + 2, Y(r.floor));
    if (r.floor < -0.004) {
      stroke(INK, 0.2, [2, 1]);
      line(x0 - 2, Y(0), x1 + 2, Y(0));
    }
    arrow(x0 - 5, top, x0 - 5, Y(0), GREY);
    font(6.3);
    upright(mm(r.top), x0 - 6.6, (top + Y(0)) / 2 + width(mm(r.top)) / 2, 6.3);

    // A frame around each point, its height above the floor, and its number.
    const taken: Box[] = [];
    const spot = (p: Point) => {
      const s = p.rects.flatMap((q) => [q.s0, q.s1]);
      const h = p.rects.flatMap((q) => [q.h0, q.h1]);
      const [a, b, c, d] = [X(Math.min(...s)), X(Math.max(...s)), Y(Math.min(r.top, Math.max(...h))), Y(Math.min(...h))];
      return { x: a - 0.7, y: c - 0.7, w: Math.max(b - a, 0.6) + 1.4, h: Math.max(d - c, 0.6) + 1.4 };
    };
    for (const p of points) if (p.kind !== "equipment") taken.push(spot(p));
    // Two points above each other share one line; the lower height is written on its own part.
    for (const p of points) {
      if (p.kind === "equipment" || p.h <= 0) continue;
      const c = colorOf(p);
      const b = spot(p);
      const px = b.x + b.w / 2;
      const below = points.filter((q) => q !== p && q.kind !== "equipment" && Math.abs(q.s - p.s) < 0.12 && q.h < p.h).sort((q, t) => t.h - q.h)[0];
      const shift = below ? 3.4 : 0;
      arrow(px + shift, b.y + b.h, px + shift, Y(0), c);
      const mid = Math.min((b.y + b.h + Y(0)) / 2, Y(0) - 3.2);
      if (Y(0) - b.y - b.h > 7) {
        patch(mm(p.h), px + shift, mid, 7, c, true);
        taken.push({ x: px + shift - 1.6, y: mid - 4, w: 3.2, h: 8 });
      }
    }
    const area: Box = { x: x0 + 0.4, y: top + 0.4, w: x1 - x0 - 0.8, h: base - top - 0.8 };
    for (const p of points) edgeLine(r, p, (s, h) => [X(s), Y(h)], taken, area);
    for (const p of points) {
      const c = colorOf(p);
      const b = spot(p);
      stroke([255, 255, 255], 0.9);
      doc.rect(b.x, b.y, b.w, b.h);
      stroke(c, 0.45);
      doc.rect(b.x, b.y, b.w, b.h);
      const [cx, cy] = [b.x + b.w / 2, b.y + (p.kind === "equipment" ? b.h / 2 : 0)];
      const q = free(cx, cy, 5.8, 5, taken, area);
      leader(q, cx, cy, c);
      doc.setFillColor(255, 255, 255);
      doc.circle(q.x + 2.9, q.y + 2.5, 2.6, "F");
      balloon(p.no, q.x + 2.9, q.y + 2.5, c, 2.2);
    }

    // Under the floor: a separate line from the corner to every point, then the doors and windows.
    const list = stops(r, w);
    const zero = X(w.datum.s);
    if (list.length > ROWS) running(list.map((p) => ({ at: X(p.s), v: p.from })), zero, base + 3.2, base + 0.6);
    else
      list.forEach((p, i) => {
        const yy = base + 3 + i * 4;
        stroke(PALE, 0.15);
        line(X(p.s), base + 0.6, X(p.s), yy);
        line(zero, base + 0.6, zero, yy);
        arrow(zero, yy, X(p.s), yy, INK);
        patch(mm(p.from), (zero + X(p.s)) / 2, yy, 6.8, INK);
      });
    const cuts = [...new Set([0, w.length, ...w.openings.flatMap((g) => [g.s0, g.s1])].map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
    const yy = base + under(r, w) - 2.5;
    stroke(PALE, 0.25);
    line(x0, yy, x1, yy);
    cuts.forEach((c, i) => {
      line(X(c), yy - 0.8, X(c), yy + 0.8);
      const d = c - (cuts[i - 1] ?? c);
      font(5.8, false, GREY);
      if (i && d * k > width(mm(d)) + 0.8) say(mm(d), (X(c) + X(cuts[i - 1])) / 2, yy - 0.7, "center");
    });

    // The notes, in the order of the numbers.
    drawNotes(r, notesOf(r, w, innerWidth(r, w, k)), x0, base + under(r, w) + 1);
  }

  function drawNotes(r: Room, { cols, cw, notes }: ReturnType<typeof notesFor>, x0: number, ny: number) {
    for (let i = 0; i < notes.length; i += cols) {
      const row = notes.slice(i, i + cols);
      row.forEach(({ p, rows, h }, j) => {
        const nx = x0 + j * (cw + 2);
        const c = colorOf(p);
        stroke(c, 0.25);
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(nx, ny, cw, h, 0.8, 0.8, "FD");
        balloon(p.no, nx + 3.2, ny + 3.2, c, 2);
        font(7.6, true);
        const tall = `${mm(p.h)} above floor`;
        say(tall, nx + 6.6, ny + 4.1);
        let ty = ny + 6.4;
        if (p.kind !== "equipment") {
          font(6.4, false, GREY);
          const far = farLines(r, p, cw);
          far.forEach((t, n) => say(t, nx + 6.6, ty + 0.9 + n * 2.9));
          ty += 3.2 + (far.length - 1) * 2.9;
        }
        for (const q of rows) {
          font(6.6, true);
          say(q.tag, nx + 1.4, ty + 2);
          const indent = Math.min(width(q.tag) + 1.5, cw * 0.55);
          font(6.6);
          q.text.forEach((t, n) => say(t, nx + 1.4 + indent, ty + 2 + n * 2.8));
          ty += q.text.length * 2.8;
        }
      });
      ny += Math.max(...row.map((q) => q.h)) + 2;
    }
  }

  // ---------- List of points ----------
  type Row = { kind: "head" | "row"; cells: string[]; lines: string[][]; h: number; color?: Rgb };
  const COLS = [9, 15, 21, 17]; // no, height, from, to edge; the rest is text
  function rowsFor(r: Room, wide = LEFT): Row[] {
    const rows: Row[] = [];
    const add = (cells: string[], notes: string[], color: Rgb) => {
      font(6.3);
      const text = notes.flatMap((t) => wrap(t, wide - COLS.reduce((a, b) => a + b, 0) - 3.5));
      rows.push({ kind: "row", cells, lines: [text], h: Math.max(1, text.length) * 2.7 + 1.5, color });
    };
    const head = (t: string, cells: string[]) => rows.push({ kind: "head", cells: [t, ...cells], lines: [], h: 5.4 });
    const loose = r.points.filter((p) => p.wall < 0);
    if (loose.length) {
      head("Free standing", ["", "", ""]);
      for (const p of loose) add([p.no, mm(p.h), "", ""], linesOf(p), colorOf(p));
    }
    if (r.ceiling.length) {
      const name = (q: Room["refX"]) => (q ? `From ${q.label.replace(/ \(.*/, "").replace("Wall ", "")}` : "");
      head("Ceiling", ["Underside", name(r.refX), name(r.refY)]);
      // One distance to the middle; two for the near and the far end of a long light; none for an LED strip.
      const away = (at: number[], q: Room["refX"]) =>
        q ? at.map((v) => Math.abs(v - q.v)).sort((a, b) => a - b).map(mm).join(" - ") : "";
      for (const c of r.ceiling) {
        const more = [
          c.kind === "strip" && o.lengths ? `${c.run?.sure === false ? "~" : ""}${metres(c.length)} long` : "",
          o.lengths && c.run && c.run.total - c.run.here > 0.05 ? `${metres(c.run.here)} of it in this room` : "",
          c.xs.length + c.ys.length > 2 ? "to both ends" : "",
          c.beside ? `${mm(c.beside.d)} from wall ${c.beside.wall}` : "",
        ].filter(Boolean);
        add(
          [c.no, mm(c.h), away(c.xs, r.refX), away(c.ys, r.refY)],
          [`${[c.item.tag, ...more].join(", ")}${c.item.comment ? ` - ${c.item.comment}` : ""}`],
          tint(c),
        );
      }
    }
    return rows;
  }
  // Draws rows until the column is full; returns what is left.
  function table(rows: Row[], x: number, y: number, bottom: number, wide = LEFT): Row[] {
    const left = [...rows];
    while (left.length) {
      const r = left[0];
      const need = r.kind === "head" ? r.h + (left[1]?.h ?? 0) : r.h;
      if (y + need > bottom) break;
      left.shift();
      const cx = COLS.reduce<number[]>((a, c) => [...a, a[a.length - 1] + c], [x]);
      if (r.kind === "head") {
        doc.setFillColor(235, 238, 242);
        doc.rect(x, y, wide, r.h - 0.6, "F");
        font(6.8, true);
        say(r.cells[0], x + 1, y + 3.4);
        font(5.6, false, GREY);
        r.cells.slice(1).forEach((c, i) => say(c, cx[i + 1] + (i === 0 ? COLS[1] : COLS[i + 1]) - 1.5, y + 3.3, "right"));
      } else {
        balloon(r.cells[0], x + 4, y + 2.1, r.color!, 1.6);
        font(6.6, true);
        r.cells.slice(1).forEach((c, i) => say(c, cx[i + 1] + COLS[i + 1] - 1.5, y + 2.9, "right"));
        font(6.3);
        r.lines[0].forEach((t, i) => say(t, cx[4] + 1.5, y + 2.8 + i * 2.7));
        stroke([225, 225, 225], 0.12);
        line(x, y + r.h - 0.2, x + wide, y + r.h - 0.2);
      }
      y += r.h;
    }
    return left;
  }

  // ---------- Room sheets ----------
  type Placed = { wall: number; x: number; y: number };
  // Shelves of elevations: how many pages they need at this scale.
  function pack(r: Room, list: number[], k: number, first: Box, next: Box): Placed[][] | null {
    const pages: Placed[][] = [[]];
    let area = first;
    let x = 0;
    let y = 0;
    let shelf = 0;
    for (const wall of list) {
      const b = blockSize(r, r.walls[wall], k);
      if (b.w > first.w || b.h > first.h) return null;
      if (x + b.w > area.w) {
        x = 0;
        y += shelf;
        shelf = 0;
      }
      if (y + b.h > area.h) {
        pages.push([]);
        area = next;
        x = y = shelf = 0;
      }
      pages[pages.length - 1].push({ wall, x: area.x + x, y: area.y + y });
      x += b.w;
      shelf = Math.max(shelf, b.h);
    }
    return pages;
  }

  function roomSheets(r: Room) {
    const list = r.walls
      .map((w, i) => ({ w, i, has: r.points.some((p) => p.wall === i) }))
      .filter(({ w, has }) => has || (o.blankWalls && !w.open && w.length > 0.35))
      .sort((p, q) => Number(q.has) - Number(p.has)) // what matters first
      .map(({ i }) => i);
    const area: Box = { x: M + LEFT + 9, y: M + 3, w: W - 2 * M - LEFT - 12, h: H - 2 * M - FOOT - 5 };
    const full: Box = { ...area, x: M + 3, w: W - 2 * M - 6 };
    let rows = rowsFor(r);
    const tall = rows.reduce((n, q) => n + q.h, 0) > 135; // the list goes on beside the walls of the next sheet
    let pages: Placed[][] = [[]];
    let den = SCALES[SCALES.length - 1];
    // Biggest scale on one sheet, unless the drawing gets too small to read; then more sheets.
    search: for (const [most, limit] of [[1, 40], [2, 40], [9, 50], [99, 150]])
      for (const d of SCALES) {
        if (d > limit) break;
        const p = pack(r, list, 1000 / d, area, tall ? area : full);
        if (p && p.length <= most) {
          pages = p;
          den = d;
          break search;
        }
      }
    const title = `${r.no}  ${r.name}`;
    const info = `${r.storey}   |   Walls 1:${den} on A3   |   All in mm, to the centre of the plate, from the finished floor (FFL)`;
    for (let i = 0; i < pages.length || rows.length; i++) {
      page(i ? `${title} (${i + 1})` : title, info);
      if (!i || (tall && i < pages.length)) {
        stroke(PALE, 0.2);
        line(M + LEFT + 6, M + 2, M + LEFT + 6, H - M - FOOT - 2);
      }
      let y = M + 4;
      if (!i) {
        y = roomPlan(r, { x: M + 3, y, w: LEFT - 1, h: 150 });
        const runs = linearIn(s.linear, r.id);
        if (hasRuns(runs)) y = lineKey(runs, M + 3, y + 1.5, LEFT - 4) + 2.5;
        const notes: string[] = [];
        if (r.floor < -0.004) notes.push(`The floor of this room is ${mm(-r.floor)} mm below FFL. Heights are still from FFL (dashed line).`);
        const open = r.walls.filter((w) => w.open).map((w) => w.name);
        if (open.length) notes.push(`Side ${open.join(", ")} ${open.length > 1 ? "are" : "is"} open to the next area and not drawn.`);
        font(6.5, false, GREY);
        for (const t of notes.flatMap((n) => wrap(n, LEFT - 4))) {
          say(t, M + 3, y + 1);
          y += 3;
        }
        y += 2;
      }
      if (!i || tall) rows = table(rows, M + 3, y, H - M - FOOT - 3);
      // A long list goes on beside itself on a sheet without elevations.
      if (i >= pages.length) for (let c = 1; c < 2 && rows.length; c++) rows = table(rows, M + 3 + c * (LEFT + 6), M + 4, H - M - FOOT - 3);
      for (const p of pages[i] ?? []) elevation(r, p.wall, p.x, p.y, 1000 / den);
      if (!list.length && !i) {
        font(8, false, GREY);
        say("No switches, sockets or wall lights in this room. The ceiling is on the left.", area.x + 4, area.y + 8);
      }
    }
  }

  // ---------- Perspective sheets: two wide views on a page, notes beside them ----------
  const PIC_W = 258;
  const ROW = (H - 2 * M - FOOT) / 2;
  const EYE = 1.45;

  // Looking square at a wall, so it stays undistorted while the room opens up around it. In a small
  // room the viewer stands back through the wall behind, which is cut away.
  function wallCamera(r: Room, w: Wall): Camera {
    const high = r.top - Math.min(0, r.floor);
    let deep = Infinity; // clear room in front of the wall
    for (let i = 1; i < 12; i++) {
      const at: P2 = [w.a[0] + (w.t[0] * w.length * i) / 12 - w.n[0] * 0.02, w.a[1] + (w.t[1] * w.length * i) / 12 - w.n[1] * 0.02];
      for (const q of r.walls) {
        const den = dot(w.n, q.n);
        if (den > -0.2) continue; // only walls that look back at this one
        const s = dot([q.a[0] - at[0], q.a[1] - at[1]], q.n) / -den;
        const hit = dot([at[0] - w.n[0] * s - q.a[0], at[1] - w.n[1] * s - q.a[1]], q.t);
        if (s > 0.1 && hit > -0.01 && hit < q.length + 0.01) deep = Math.min(deep, s);
      }
    }
    const distance = Math.max(2.4, Math.min(9, 0.62 * Math.max(w.length * 1.1, high * 2)));
    const inside = deep > distance + 0.3;
    const open = inside ? Infinity : distance / Math.max(0.4, distance - deep + 0.03);
    const k = Math.min(open, 1.55); // how much more than the wall itself is in the picture
    const eye = Math.min(EYE, r.top * 0.6);
    const [y0, y1] = [(Math.min(0, r.floor) - eye) * k, (r.top - eye) * k];
    const half = Math.max(w.length / 2 + 0.03, Math.min((w.length / 2) * open, ((y1 - y0) * PIC_W) / (ROW - 14) / 2));
    const mid: P2 = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
    return {
      eye: [mid[0] - w.n[0] * distance, mid[1] - w.n[1] * distance, r.ffl + eye],
      right: [w.t[0], w.t[1], 0],
      up: [0, 0, 1],
      forward: [w.n[0], w.n[1], 0],
      distance,
      near: Math.max(0.15, inside ? 0 : distance - deep + 0.03),
      x0: -half,
      x1: half,
      y0,
      y1,
    };
  }

  // Straight down with the ceiling lifted off; the same way round as the plans.
  function topCamera(r: Room): Camera {
    const { ex, ey } = planAxes(r);
    const xs = r.outline.map((p) => dot(p, ex));
    const ys = r.outline.map((p) => dot(p, ey));
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const distance = Math.max(4.5, 1.15 * Math.max(x1 - x0, y1 - y0)) + r.top; // to the floor
    const near = distance - r.top - 0.02;
    const k = (distance / near) * 1.02;
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return {
      eye: [cx * ex[0] + cy * ey[0], cx * ex[1] + cy * ey[1], r.ffl + distance],
      right: [ex[0], ex[1], 0],
      up: [ey[0], ey[1], 0],
      forward: [0, 0, -1],
      distance,
      near: near - 0.4, // lights above a false ceiling still show
      x0: ((x0 - x1) / 2) * k - 0.12,
      x1: ((x1 - x0) / 2) * k + 0.12,
      y0: ((y0 - y1) / 2) * k - 0.12,
      y1: ((y1 - y0) / 2) * k + 0.12,
    };
  }

  function viewSheets(r: Room) {
    const list = r.walls.map((_, i) => i).filter((i) => on(r, r.walls[i]).length);
    // Only ceiling points: still show the room once, towards its longest wall.
    if (!list.length) {
      const i = r.walls.map((w, n) => ({ w, n })).filter(({ w }) => !w.open).sort((a, b) => b.w.length - a.w.length)[0]?.n;
      if (i !== undefined) list.push(i);
    }
    const views: (number | null)[] = [null, ...list];
    views.forEach((v, i) => {
      if (i % 2 === 0) page(i ? `${r.no}  ${r.name} (${i / 2 + 1})` : `${r.no}  ${r.name}`, `${r.storey}   |   Perspective, not to scale   |   All in mm, to the centre of the plate, from the finished floor (FFL)`);
      const y = M + (i % 2) * ROW;
      if (i % 2) {
        stroke(PALE, 0.2);
        line(M + 3, y, W - M - 3, y);
      }
      if (v === null) fromAbove(r, y);
      else towards(r, v, y);
    });
  }

  // Picture in its box; returns where a model point is on the paper.
  function viewPicture(r: Room, c: Camera, ids: number[], y: number, faded?: Set<number>) {
    const k = Math.min(PIC_W / (c.x1 - c.x0), (ROW - 14) / (c.y1 - c.y0));
    const [w, h] = [(c.x1 - c.x0) * k, (c.y1 - c.y0) * k];
    const box: Box = { x: M + 4 + (PIC_W - w) / 2, y: y + 10 + (ROW - 14 - h) / 2, w, h };
    picture(drawView(items(ids), c, PX * k, faded), box.x, box.y, w, h);
    stroke(INK, 0.3);
    doc.rect(box.x, box.y, w, h);
    const to = (px: number, py: number, z: number): P2 | null => {
      const q = seeAt(c, px, py, r.ffl + z);
      if (!q) return null;
      const at: P2 = [box.x + q[0] * k, box.y + h - q[1] * k];
      return at[0] > box.x + 1 && at[0] < box.x + w - 1 && at[1] > box.y + 1 && at[1] < box.y + h - 1 ? at : null;
    };
    return { box, to, k };
  }
  const tagged = (no: string, at: P2, c: Rgb, taken: Box[], area: Box, small = false) => {
    const s = small ? 4.6 : 5.8;
    const b = free(at[0], at[1], s, s, taken, area);
    leader(b, at[0], at[1], c);
    doc.setFillColor(255, 255, 255);
    doc.circle(b.x + s / 2, b.y + s / 2, small ? 2.1 : 2.7, "F");
    balloon(no, b.x + s / 2, b.y + s / 2, c, small ? 1.75 : 2.3);
  };
  const letter = (name: string, at: P2) => {
    stroke(INK, 0.25);
    doc.setFillColor(255, 255, 255);
    doc.circle(at[0], at[1], 2.5, "FD");
    font(7.5, true);
    say(name, at[0], at[1] + 0.95, "center");
  };

  // Draws the strip and track lights over a view; returns where they are on the paper.
  function runsIn(r: Room, to: (px: number, py: number, z: number) => P2 | null) {
    return r.ceiling.flatMap((c) =>
      (c.run?.parts ?? []).flatMap(([a, b]) => {
        const pts = Array.from({ length: 61 }, (_, i) => to(a[0] + ((b[0] - a[0]) * i) / 60, a[1] + ((b[1] - a[1]) * i) / 60, Math.min(c.h, r.top - 0.01))).filter((p): p is P2 => !!p);
        if (pts.length < 2) return [];
        const [p, q] = [pts[0], pts[pts.length - 1]];
        runLine(c.run!.kind, p, q);
        return [{ c, a: p, b: q, value: size2(a, b) }];
      }),
    );
  }

  function fromAbove(r: Room, y: number) {
    font(10, true);
    say("From above", M + 4, y + 6.8);
    font(6.5, false, GREY);
    say("ceiling lifted off; fans and lights are shown where they hang", M + 4 + 26, y + 6.8);
    lineKey(linearIn(s.linear, r.id), M + 4 + 105, y + 6.8);
    const c = topCamera(r);
    const { box, to } = viewPicture(r, c, r.around.filter((id) => !r.lid.has(id)), y);
    const taken: Box[] = [];
    for (const w of r.walls) {
      if (w.length < 0.35) continue;
      const at = to((w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2, r.top * 0.8);
      if (!at) continue;
      letter(w.name, at);
      taken.push({ x: at[0] - 2.5, y: at[1] - 2.5, w: 5, h: 5 });
    }
    const seen = runsIn(r, to);
    const start = (q: CeilingPoint) => {
      const own = seen.filter((v) => v.c === q).sort((a, b) => size2(b.a, b.b) - size2(a.a, a.b))[0];
      return own ? ([own.a[0] + (own.b[0] - own.a[0]) * 0.12, own.a[1] + (own.b[1] - own.a[1]) * 0.12] as P2) : to(...middleOf(r, q), Math.min(q.h, r.top));
    };
    const spots = [
      ...r.ceiling.map((q) => ({ no: q.no, at: start(q), col: tint(q) })),
      ...r.points.filter((p) => p.kind !== "equipment" || p.wall < 0).map((p) => ({ no: p.no, at: to(p.at[0], p.at[1], p.h), col: colorOf(p) })),
    ].filter((q): q is { no: string; at: P2; col: Rgb } => !!q.at);
    for (const q of spots) {
      doc.setFillColor(...q.col);
      stroke([255, 255, 255], 0.3);
      doc.circle(q.at[0], q.at[1], 0.9, "FD");
      taken.push({ x: q.at[0] - 1.2, y: q.at[1] - 1.2, w: 2.4, h: 2.4 });
    }
    if (o.lengths) for (const v of seen) runLength(v.value, v.c.run!.sure, v.c.run!.kind, v.a, v.b, taken);
    for (const q of spots) tagged(q.no, q.at, q.col, taken, box, true);
    const wide = W - 2 * M - PIC_W - 14;
    const left = table(rowsFor(r, wide), M + PIC_W + 10, y + 5, y + ROW - 3, wide);
    if (left.length) {
      font(6.5, false, GREY);
      say(`...and ${left.filter((q) => q.kind === "row").length} more, see the flat drawings`, M + PIC_W + 10, y + ROW - 1.5);
    }
  }
  // A strip that runs on into other rooms is marked in the middle of its part in this one.
  function middleOf(r: Room, c: CeilingPoint): P2 {
    if (c.kind !== "strip" || c.run?.parts.length) return c.at;
    const mid = (i: 0 | 1) => {
      const own = r.outline.map((p) => p[i]);
      const q = c.poly.map((p) => Math.max(Math.min(...own), Math.min(Math.max(...own), p[i])));
      return (Math.min(...q) + Math.max(...q)) / 2;
    };
    return [mid(0), mid(1)];
  }

  function towards(r: Room, index: number, y: number) {
    const w = r.walls[index];
    font(10, true);
    say(`Towards wall ${w.name}`, M + 4, y + 6.8);
    const c = wallCamera(r, w);
    // Behind the near limit nothing is drawn, so nothing there can be in the way either.
    const faded = inFront(r, w, r.around, (at) => {
      const d: V3N = [at[0] - c.eye[0], at[1] - c.eye[1], at[2] - c.eye[2]];
      const s = c.near / (d[0] * c.forward[0] + d[1] * c.forward[1] + d[2] * c.forward[2]);
      return [c.eye[0] + d[0] * s, c.eye[1] + d[1] * s, c.eye[2] + d[2] * s];
    });
    const { box, to, k } = viewPicture(r, c, r.around, y, faded);
    const n = r.walls.length;
    const taken: Box[] = [];
    // The walls at the sides, by letter.
    for (const [q, end] of [[r.walls[(index + n - 1) % n], 1], [r.walls[(index + 1) % n], 0]] as const) {
      const back = Math.min(q.length / 2, 0.6);
      const s = end ? q.length - back : back;
      if (dot(q.n, w.t) * (end ? -1 : 1) < 0.5 || q.open) continue;
      const at = to(q.a[0] + q.t[0] * s, q.a[1] + q.t[1] * s, r.top * 0.8);
      if (at) {
        letter(q.name, at);
        taken.push({ x: at[0] - 2.5, y: at[1] - 2.5, w: 5, h: 5 });
      }
    }
    const S = (s: number, h: number) => to(w.a[0] + w.t[0] * s, w.a[1] + w.t[1] * s, h);
    const points = on(r, w);
    const spot = (p: Point): Box | null => {
      const ss = p.rects.flatMap((q) => [q.s0, q.s1]);
      const hh = p.rects.flatMap((q) => [q.h0, q.h1]);
      const [s0, s1, h0, h1] = [Math.min(...ss), Math.max(...ss), Math.min(...hh), Math.min(r.top, Math.max(...hh))];
      const m = S((s0 + s1) / 2, (h0 + h1) / 2);
      return m && { x: m[0] - ((s1 - s0) * k) / 2 - 0.7, y: m[1] - ((h1 - h0) * k) / 2 - 0.7, w: (s1 - s0) * k + 1.4, h: (h1 - h0) * k + 1.4 };
    };
    for (const p of points) {
      const b = spot(p);
      if (b && p.kind !== "equipment") taken.push(b);
    }
    // Heights and distances lie in the plane of the wall, so they are true there.
    for (const p of points) {
      const b = spot(p);
      const foot = S(p.s, 0);
      if (!b || !foot || p.kind === "equipment" || p.h <= 0) continue;
      const lower = points.some((q) => q !== p && q.kind !== "equipment" && Math.abs(q.s - p.s) < 0.12 && q.h < p.h);
      const px = b.x + b.w / 2 + (lower ? 3.4 : 0);
      arrow(px, b.y + b.h, px, foot[1], colorOf(p));
      if (foot[1] - b.y - b.h > 7) {
        const mid = (b.y + b.h + foot[1]) / 2;
        patch(mm(p.h), px, mid, 7, colorOf(p), true);
        taken.push({ x: px - 1.6, y: mid - 4, w: 3.2, h: 8 });
      }
    }
    for (const p of points) edgeLine(r, p, S, taken, box);
    const zero = S(Math.max(0.001, Math.min(w.length - 0.001, w.datum.s)), 0);
    stops(r, w).slice(0, ROWS).forEach((p, i) => {
      const foot = S(p.s, 0);
      if (!foot || !zero) return;
      const yy = Math.min(foot[1] + 3 + i * 4, box.y + box.h - 2);
      stroke([255, 255, 255], 0.7);
      line(zero[0], yy, foot[0], yy);
      arrow(zero[0], yy, foot[0], yy, INK);
      patch(mm(p.from), (zero[0] + foot[0]) / 2, yy, 6.8, INK);
      taken.push({ x: Math.min(zero[0], foot[0]), y: yy - 1.5, w: Math.abs(zero[0] - foot[0]), h: 3 });
    });
    for (const p of points) {
      const b = spot(p);
      if (!b) continue;
      stroke([255, 255, 255], 0.9);
      doc.rect(b.x, b.y, b.w, b.h);
      stroke(colorOf(p), 0.45);
      doc.rect(b.x, b.y, b.w, b.h);
      tagged(p.no, [b.x + b.w / 2, b.y + (p.kind === "equipment" ? b.h / 2 : 0)], colorOf(p), taken, box);
    }
    const seen = runsIn(r, to);
    if (o.lengths) for (const v of seen) runLength(v.value, v.c.run!.sure, v.c.run!.kind, v.a, v.b, taken);
    // Fans and lights in sight; their notes are beside the view from above.
    for (const q of r.ceiling) {
      if (q.kind === "strip") continue;
      const at = to(q.at[0], q.at[1], Math.min(q.h, r.top - 0.01));
      if (at) tagged(q.no, at, tint(q), taken, box, true);
    }
    const nx = M + PIC_W + 10;
    const wide = W - 2 * M - PIC_W - 14;
    if (points.length) drawNotes(r, notesFor(r, points, wide), nx, y + 5);
    else {
      font(7.5, false, GREY);
      say("Nothing on this wall. Ceiling points are in the view from above.", nx, y + 8);
    }
  }

  // ---------- Key plan of one floor ----------
  function floorPlan(storey: string, rooms: Room[]) {
    const { ex, ey } = planAxes([...rooms].sort((a, b) => b.outline.length - a.outline.length || b.walls[0].length - a.walls[0].length)[0]);
    const all = rooms.flatMap((r) => r.outline.map((p): P2 => [dot(p, ex), dot(p, ey)]));
    const lo: P2 = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))];
    const hi: P2 = [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
    const area: Box = { x: M + 8, y: M + 8, w: W - 2 * M - 16, h: H - 2 * M - FOOT - 16 };
    const den = FLOOR_SCALES.find((d) => ((hi[0] - lo[0]) * 1000) / d <= area.w && ((hi[1] - lo[1]) * 1000) / d <= area.h) ?? 500;
    const k = 1000 / den;
    page(`Key plan  ${storey}`, `1:${den} on A3   |   Point numbers are those of the room sheets${chosen.length < s.rooms.length ? "; rooms in grey are not in this set" : ""}`);
    const x0 = area.x + (area.w - (hi[0] - lo[0]) * k) / 2;
    const y1 = area.y + (area.h + (hi[1] - lo[1]) * k) / 2;
    const to = (p: P2): P2 => [x0 + (dot(p, ex) - lo[0]) * k, y1 - (dot(p, ey) - lo[1]) * k];
    for (const r of rooms) {
      doc.setFillColor(250, 250, 250);
      poly(r.outline.map(to), "F");
      for (const w of r.walls) {
        const p = (s: number): P2 => to([w.a[0] + w.t[0] * s, w.a[1] + w.t[1] * s]);
        stroke(PALE, 0.25, [1.5, 1]);
        line(...p(0), ...p(w.length));
        stroke(INK, 0.45);
        for (const [a, b] of w.built) line(...p(a), ...p(b));
        for (const g of w.openings) {
          stroke([255, 255, 255], 0.7);
          line(...p(g.s0), ...p(g.s1));
          stroke(GREY, 0.2);
          line(...p(g.s0), ...p(g.s1));
        }
      }
    }
    const sum = linearTotal({ ...s.linear, lights: [] });
    for (const { space, sum: own } of linearRows(s.linear))
      if (space.storey === storey)
        for (const q of LINEAR_KINDS) {
          sum[q].n += own[q].n;
          sum[q].length += own[q].length;
        }
    lineKey(sum, M + 4, M + 6);
    const taken: Box[] = [];
    for (const r of rooms) {
      for (const c of r.ceiling) {
        ceilingSymbol(c, to);
        const [x, y] = to(c.at);
        if (c.kind !== "strip") taken.push({ x: x - 1.6, y: y - 1.6, w: 3.2, h: 3.2 });
      }
      for (const p of r.points.filter((q) => q.kind !== "equipment")) {
        const [x, y] = to(p.at);
        doc.setFillColor(...colorOf(p));
        doc.rect(x - 0.9, y - 0.9, 1.8, 1.8, "F");
        taken.push({ x: x - 1, y: y - 1, w: 2, h: 2 });
      }
    }
    if (o.lengths)
      for (const r of rooms)
        for (const c of r.ceiling) for (const [a, b] of c.run?.parts ?? []) runLength(size2(a, b), c.run!.sure, c.run!.kind, to(a), to(b), taken, 5.4);
    for (const r of rooms) {
      const c = to([(Math.min(...r.outline.map((p) => p[0])) + Math.max(...r.outline.map((p) => p[0]))) / 2, (Math.min(...r.outline.map((p) => p[1])) + Math.max(...r.outline.map((p) => p[1]))) / 2]);
      font(7.5, isChosen(r.id), isChosen(r.id) ? INK : GREY);
      const t = `${r.no} ${r.name}`;
      const w = width(t) + 1.5;
      let y = c[1];
      for (const d of [0, 5, -5, 9, -9, 13, -13]) {
        if (taken.some((q) => hits({ x: c[0] - w / 2, y: c[1] + d - 2.2, w, h: 3.6 }, q, 0.2))) continue;
        y = c[1] + d;
        break;
      }
      taken.push({ x: c[0] - w / 2, y: y - 2.4, w, h: 3.8 });
      say(t, c[0], y + 0.6, "center");
    }
    for (const r of rooms.filter((q) => isChosen(q.id)))
      for (const p of r.points.filter((q) => q.kind !== "equipment")) {
        const [x, y] = to(p.at);
        const b = free(x, y, 4.4, 3.6, taken, area);
        leader(b, x, y, colorOf(p));
        balloon(p.no, b.x + 2.2, b.y + 1.8, colorOf(p), 1.7);
      }
  }

  // ---------- Strip and track lights: lengths by room ----------
  function linearSheet() {
    const total = linearTotal(s.linear);
    const kinds = LINEAR_KINDS.filter((k) => total[k].n);
    const rows = linearRows(s.linear);
    const title = "Strip and track lights: lengths";
    const info = "Whole model   |   In metres, measured in the model   |   A light that runs through several rooms is divided over them";
    const [x, wide, col] = [M + 8, 236, 44];
    const right = (i: number) => x + wide - (kinds.length - 1 - i) * col;
    let y = 0;
    const head = (more: boolean) => {
      page(more ? `${title} (continued)` : title, info);
      y = M + 12;
      font(8, true);
      say("Room", x, y);
      kinds.forEach((k, i) => {
        font(8, true, LINEAR[k].rgb);
        say(LINEAR[k].label, right(i), y, "right");
        runLine(k, [right(i) - 14, y + 2.2], [right(i), y + 2.2]);
      });
      y += 5;
      stroke(INK, 0.3);
      line(x, y, x + wide, y);
      y += 5;
    };
    head(false);
    // Totals by product, beside the table.
    const px = x + wide + 18;
    let py = M + 12;
    font(10, true);
    say("Total by type", px, py);
    py += 7;
    for (const k of kinds) {
      font(8.5, true, LINEAR[k].rgb);
      say(LINEAR[k].label, px, py);
      say(`${metres(total[k].length)}  (${total[k].n})`, W - M - 8, py, "right");
      py += 4.8;
      for (const t of linearTypes(s.linear, k)) {
        font(8);
        const l = wrap(t.name, 72);
        l.forEach((q, i) => say(q, px + 3, py + i * 3.8));
        say(`${metres(t.length)}  (${t.n})`, W - M - 8, py, "right");
        py += l.length * 3.8 + 0.8;
      }
      py += 3;
    }
    font(7, false, GREY);
    const notes = [
      "In brackets: how many lights. One that runs through several rooms is counted in each of them, but its length is divided.",
      "Net lengths from the model. Add for cutting, joints and feed ends when ordering.",
      ...(s.linear.lights.some((l) => !l.sure) ? ["~ in the drawings: a bent light without a Length property; only its longest side is known."] : []),
    ];
    for (const l of notes.flatMap((n) => wrap(n, W - M - 8 - px))) {
      say(l, px, py);
      py += 3.3;
    }

    const cells = (sum: LinearSum, bold: boolean, c: Rgb) =>
      kinds.forEach((k, i) => {
        font(8, bold, c);
        say(sum[k].n ? `${sum[k].length.toFixed(2)}  (${sum[k].n})` : "-", right(i), y, "right");
      });
    const no = new Map(s.rooms.map((r) => [r.id, r.no]));
    const bottom = H - M - FOOT - 8;
    rows.forEach(({ space, sum }, i) => {
      const fresh = i === 0 || space.storey !== rows[i - 1].space.storey;
      if (y + (fresh ? 12 : 5) > bottom) head(true);
      if (fresh && space.storey) {
        y += i ? 2 : 0;
        doc.setFillColor(235, 238, 242);
        doc.rect(x, y - 3.6, wide, 5, "F");
        font(8, true);
        say(space.storey, x + 1, y);
        y += 5.6;
      }
      font(8);
      say(`${no.get(space.id) ?? ""}`, x + 1, y);
      say(space.name, x + 9, y);
      cells(sum, false, INK);
      stroke([225, 225, 225], 0.12);
      line(x, y + 1.5, x + wide, y + 1.5);
      y += 5;
    });
    if (y + 8 > bottom) head(true);
    stroke(INK, 0.3);
    line(x, y - 2.6, x + wide, y - 2.6);
    y += 1.6;
    font(9, true);
    say("Total", x + 1, y);
    cells(total, true, INK);
  }

  // ---------- Cover ----------
  function cover() {
    frame(`Electrical points: ${o.style === "flat" ? "room elevations" : "perspective views"}`, "Dimensions in mm");
    font(24, true);
    say(o.title, M + 8, M + 18);
    font(11, false, GREY);
    say(`Electrical ${o.style === "flat" ? "room elevations" : "perspective views"}   |   ${o.date}`, M + 8, M + 26);

    let y = M + 40;
    const x = M + 8;
    font(10, true);
    say("How to read the sheets", x, y);
    y += 6;
    font(8);
    for (const t of [
      ...(o.style === "flat"
        ? [
            "Each picture is a wall seen straight on from inside the room, without perspective. Curtains are left out.",
            "The wall letters are on the ceiling picture. They run clockwise.",
            "The number at a point is explained in the note with the same number, right under the picture.",
          ]
        : [
            "Each room starts with a view from above, then a view towards every wall that has points. Curtains are left out.",
            "The letters in circles name the walls. They run clockwise.",
            "The number at a point is explained in the note with the same number, beside the picture.",
          ]),
      "Furniture or equipment in front of a switch, socket or wall light is drawn see-through.",
      "Heights run from the finished floor (FFL) to the centre of the plate. Distances start at the corner or edge named in the note.",
      "The distance written at a point itself is from its centre to the nearest door or window edge.",
      "Distances are from the wall face in the model. Tiles or extra plaster on a side wall reduce them by their thickness.",
      "Modules are listed from left to right; equal ones are counted together.",
      "Do not scale from the print. Confirm on site before chasing walls.",
    ])
      for (const [i, l] of wrap(`-  ${t}`, 118).entries()) {
        say(i ? `   ${l}` : l, x, y);
        y += 4.2;
      }
    y += 5;
    font(10, true);
    say("Legend", x, y);
    y += 6;
    const key = (draw: (cx: number, cy: number) => void, t: string) => {
      draw(x + 4, y - 1);
      font(8);
      say(t, x + 13, y);
      y += 6;
    };
    const box = (c: Rgb, fill: boolean) => (cx: number, cy: number) => {
      stroke(c, 0.3);
      doc.setFillColor(...(fill ? c : ([255, 255, 255] as Rgb)));
      doc.rect(cx - 1.2, cy - 1.6, 2.4, 3.2, "FD");
      if (!fill) {
        doc.setFillColor(...c);
        doc.circle(cx, cy, 0.4, "F");
      }
    };
    key(box(COLOR.board, true), "Switch or fan regulator (board with switches: blue number)");
    key(box(COLOR.socket, false), "Socket (sockets only: red number)");
    const demo = (kind: CeilingPoint["kind"], a: number, b: number) => (cx: number, cy: number) =>
      ceilingSymbol({ kind, at: [cx, cy], poly: [[cx - a, cy - b], [cx + a, cy - b], [cx + a, cy + b], [cx - a, cy + b]] } as CeilingPoint, (p) => p);
    key(demo("light", 1, 1), "Light");
    const all = linearTotal(s.linear);
    for (const k of LINEAR_KINDS)
      if (all[k].n) key((cx, cy) => runLine(k, [cx - 4, cy], [cx + 4, cy]), `${LINEAR[k].label}${o.lengths ? `: ${metres(all[k].length)} in ${all[k].n} light${all[k].n > 1 ? "s" : ""}, whole model` : ""}`);
    key(demo("fan", 2.2, 2.2), "Fan or exhaust");
    key(demo("equipment", 3, 1.4), "Equipment: AC unit, TV, cooker hood, water heater (E on walls)");
    key((cx, cy) => balloon("C1", cx, cy, COLOR.light), "Point at the ceiling, set out on the room plan");

    // Quantities
    const qx = M + 142;
    let qy = M + 40;
    font(10, true);
    say("Quantities in the whole model", qx, qy);
    qy += 6;
    let group = "";
    for (const q of s.quantities) {
      if (q.group !== group) {
        group = q.group;
        qy += 1.5;
        font(8, true);
        say(group, qx, qy);
        say(String(s.quantities.filter((v) => v.group === group).reduce((n, v) => n + v.n, 0)), qx + 88, qy, "right");
        qy += 4.4;
      }
      font(8);
      say(q.name, qx + 4, qy);
      say(String(q.n), qx + 88, qy, "right");
      qy += 4;
    }

    // Index and checks
    const cx = M + 246;
    const cw = W - 2 * M - 246 - 8;
    let cy = M + 40;
    font(10, true);
    say(chosen.length < s.rooms.length ? `Rooms (${chosen.length} of ${s.rooms.length} in this set)` : "Rooms", cx, cy);
    cy += 6;
    const half = Math.ceil(s.rooms.length / 2);
    s.rooms.forEach((r, i) => {
      const px = cx + (i < half ? 0 : cw / 2);
      const py = cy + (i % half) * 4.4;
      font(8, false, isChosen(r.id) ? INK : [165, 165, 165]);
      say(`${r.no}  ${r.name}`, px, py);
      const link = first.get(r.id);
      if (link) {
        say(`p. ${link}`, px + cw / 2 - 8, py, "right");
        doc.link(px, py - 3, cw / 2 - 8, 4.2, { pageNumber: link });
      }
    });
    cy += half * 4.4 + 2;
    font(7, false, GREY);
    const notes = [
      ...(s.empty.length ? [`No electrical points: ${s.empty.join(", ")}.`] : []),
      ...(s.loose.length ? [`Outside the rooms, not on these sheets: ${[...new Set(s.loose.map((l) => l.f.tag))].map((t) => `${t} (${s.loose.filter((l) => l.f.tag === t).length})`).join(", ")}.`] : []),
    ];
    for (const l of notes.flatMap((n) => wrap(n, cw))) {
      say(l, cx, cy);
      cy += 3.4;
    }
    const lamps = s.lamps.filter((l) => isChosen(l.room));
    const checks = [
      ...s.checks.filter((c) => isChosen(c.room)).map((c) => c.text),
      ...(lamps.length ? [`Ceiling lights are not modelled at the ceiling, in mm: ${lamps.map((l) => l.text).join(", ")}. Fix them at ceiling level.`] : []),
    ];
    if (checks.length) {
      cy += 5;
      font(10, true, COLOR.socket);
      say("Check before issuing", cx, cy);
      cy += 5.5;
      font(7.5);
      for (const [i, c] of checks.entries()) {
        const l = wrap(`-  ${c}`, cw);
        if (cy + l.length * 3.5 > H - M - FOOT - 5) {
          say(`...and ${checks.length - i} more`, cx, cy);
          break;
        }
        l.forEach((t, k) => say(k ? `   ${t}` : t, cx, cy + k * 3.5));
        cy += l.length * 3.5 + 0.8;
      }
    }
  }

  // ---------- The set ----------
  const first = new Map<number, number>(); // room -> its page
  const floors = [...new Set(s.rooms.map((r) => r.storey))];
  for (const f of floors) floorPlan(f, s.rooms.filter((r) => r.storey === f));
  if (o.lengths && s.linear.lights.length) linearSheet();
  for (const [i, r] of chosen.entries()) {
    o.progress?.(i, chosen.length);
    await new Promise((done) => setTimeout(done)); // keeps the page alive
    first.set(r.id, doc.getNumberOfPages() + 1);
    if (o.style === "flat") roomSheets(r);
    else viewSheets(r);
  }
  doc.setPage(1);
  cover();
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    font(8, false, GREY);
    say(`${o.title}   |   ${o.date}   |   ${i} / ${n}`, W - M - 4, H - M - 4, "right");
  }
  doc.setProperties({ title: `${o.title}: electrical room elevations` });
  return doc;
}
