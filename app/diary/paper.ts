// app/diary/paper.ts - the sheet. All positions are in paper units, and the whole sheet
// is scaled to the screen, so a line of text or a doodle sits in the same place on a
// phone and on a computer.

import type { Stroke } from "./api";

export const PAPER_W = 440;
export const PAPER_H = 622;

/** The writing area: 20 ruled lines, the first one starting at TOP. */
export const TOP = 84;
export const LINE = 26;
export const LINES = 20;
export const MARGIN = 26;
export const FONT = 17;

export const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export const round = (v: number) => Math.round(v * 10) / 10;

export const INKS = [
  { name: "Blue-black", c: "#1f2a44" },
  { name: "Blue", c: "#1d5fc4" },
  { name: "Red", c: "#c8312b" },
  { name: "Green", c: "#1c7a4b" },
  { name: "Orange", c: "#e07b16" },
  { name: "Highlighter", c: "#ffe45c" },
];
export const PENS = [
  { name: "Fine", w: 1.6 },
  { name: "Medium", w: 3.5 },
  { name: "Broad", w: 12 },
];

/** Draws a stroke, or only its newest part (from point `from`) while the pen is moving. */
export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, from = 0) {
  const p = s.p;
  const n = p.length / 2;
  const x = (i: number) => p[i * 2] / 10;
  const y = (i: number) => p[i * 2 + 1] / 10;
  ctx.strokeStyle = ctx.fillStyle = s.c;
  ctx.lineWidth = s.w;
  ctx.lineCap = ctx.lineJoin = "round";
  // like a real highlighter, light ink must not cover darker ink under it
  ctx.globalCompositeOperation = "darken";
  ctx.beginPath();
  if (n === 1) {
    ctx.arc(x(0), y(0), s.w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const mid = (i: number) => [(x(i - 1) + x(i)) / 2, (y(i - 1) + y(i)) / 2] as const;
  let i = Math.max(1, from);
  if (i === 1) ctx.moveTo(x(0), y(0));
  else ctx.moveTo(...mid(i - 1));
  for (; i < n; i++) ctx.quadraticCurveTo(x(i - 1), y(i - 1), ...mid(i));
  if (from === 0) ctx.lineTo(x(n - 1), y(n - 1)); // the finished stroke reaches the last point
  ctx.stroke();
}

/** Is the point (paper units) within `r` of the stroke? */
export function hits(s: Stroke, px: number, py: number, r: number): boolean {
  const reach = (r + s.w / 2) ** 2;
  const p = s.p;
  for (let i = 0; i < p.length; i += 2) {
    const ax = p[i] / 10, ay = p[i + 1] / 10;
    const bx = (p[i + 2] ?? p[i]) / 10, by = (p[i + 3] ?? p[i + 1]) / 10;
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    if ((px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2 <= reach) return true;
  }
  return false;
}

/**
 * Where to cut text that is too long for one page, or null if it fits.
 * `box` is a hidden textarea of the same size as the writing area.
 */
export function cutPoint(box: HTMLTextAreaElement, text: string): number | null {
  const fits = (t: string) => {
    box.value = t;
    return box.scrollHeight <= box.clientHeight;
  };
  if (fits(text)) return null;
  if (text.endsWith("\n") && fits(text.slice(0, -1))) return text.length;
  let lo = 0;
  let hi = text.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (fits(text.slice(0, mid))) lo = mid;
    else hi = mid;
  }
  if (/\s/.test(text[lo])) return lo + 1;
  const space = text.slice(0, lo).search(/\s\S*$/);
  if (space > 0) return space + 1;
  // one endless word: cut inside it, but not inside an emoji
  return Math.max(1, /[\uDC00-\uDFFF]/.test(text[lo]) ? lo - 1 : lo);
}

// ── dates ───────────────────────────────────────────────────────────────────
export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => iso(new Date());
export const toDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const isDate = (s: string | null): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(toDate(s)) === s;
export const shift = (s: string, days: number) => {
  const d = toDate(s);
  d.setDate(d.getDate() + days);
  return iso(d);
};
const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-IN", options);
  return (s: string) => f.format(toDate(s));
};
export const weekday = format({ weekday: "long" });
export const monthYear = format({ month: "long", year: "numeric" });
export const dayMonth = format({ weekday: "short", day: "numeric", month: "short" });
export const shortDate = format({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const longDate = format({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
