// Export of a drawing view: SVG and PDF at paper scale (millimetres), no dependencies.
// Layers: white page, optional raster of the 3D cut (JPEG), then vector Plan symbols and annotations.
import type { N3, View } from "./drawing";
import type { Line, Text } from "./annotations";

type P2 = [number, number];
export type SheetImage = {
  url: string; // JPEG data URL
  px: [number, number]; // pixel size of the JPEG
  x: number; // placement on the page, mm
  y: number;
  w: number;
  h: number;
};
export type Sheet = {
  w: number; // paper mm
  h: number;
  size: number; // text height, mm
  paths: { pts: P2[]; width: number; grey: number }[];
  texts: { at: P2; angle: number; text: string; align: string }[];
  image?: SheetImage;
};

const TEXT_MM = 2.5;
const dot = (a: N3, b: N3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Projects scene points onto the drawing's view frame. den = scale denominator (100 for 1:100).
export function buildSheet(view: View, den: number, data: { lines: Line[]; texts: Text[] }): Sheet {
  const k = 1000 / den; // metres to paper mm
  const proj = (q: N3): P2 => {
    const d: N3 = [q[0] - view.p[0], q[1] - view.p[1], q[2] - view.p[2]];
    return [(dot(d, view.x) + view.w / 2) * k, (view.h / 2 - dot(d, view.y)) * k];
  };
  const paths: Sheet["paths"] = [];
  for (const line of data.lines) {
    const pts = line.pts.map(proj);
    paths.push({ pts, width: line.plan ? 0.13 : 0.25, grey: line.plan ? 0.3 : 0 });
    if (line.dim) for (const [x, y] of pts) paths.push({ pts: [[x - 1, y + 1], [x + 1, y - 1]], width: 0.35, grey: 0 });
  }
  const texts: Sheet["texts"] = data.texts.map((t) => {
    const p = proj(t.at);
    const q = proj(t.along);
    let angle = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
    if (angle > 90 || angle <= -90) angle += 180; // keep text readable
    return { at: p, angle, text: t.text, align: t.align };
  });
  return { w: view.w * k, h: view.h * k, size: TEXT_MM, paths, texts };
}

// "bottom-left", "top-middle", "center" ... -> vertical anchor and text-anchor
function align(a: string) {
  const [v, hz = "middle"] = a === "center" ? ["center"] : a.split("-");
  return { v, anchor: hz === "left" ? "start" : hz === "right" ? "end" : "middle" };
}
// baseline of row i in em, measured down from the anchor point
function rowEm(v: string, rows: number, i: number) {
  const first = v === "top" ? 0.8 : v === "bottom" ? -0.25 - (rows - 1) * 1.2 : 0.35 - (rows - 1) * 0.6;
  return first + 1.2 * i;
}
const rowsOf = (s: string) => s.split(/\r?\n|\\n/);

// ---- SVG ----
export function toSvg(s: Sheet): string {
  const n = (v: number) => +v.toFixed(3);
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(s.w)}mm" height="${n(s.h)}mm" viewBox="0 0 ${n(s.w)} ${n(s.h)}" font-family="Helvetica, Arial, sans-serif">`,
    `<defs><clipPath id="page"><rect width="${n(s.w)}" height="${n(s.h)}"/></clipPath></defs>`,
    `<rect width="${n(s.w)}" height="${n(s.h)}" fill="#fff"/>`,
    `<g clip-path="url(#page)" fill="none" stroke-linecap="round" stroke-linejoin="round">`,
  ];
  if (s.image) {
    const i = s.image;
    out.push(`<image x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}" preserveAspectRatio="none" href="${i.url}"/>`);
  }
  for (const p of s.paths) {
    const g = Math.round(p.grey * 255);
    out.push(`<polyline points="${p.pts.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" stroke="rgb(${g},${g},${g})" stroke-width="${p.width}"/>`);
  }
  for (const t of s.texts) {
    const { v, anchor } = align(t.align);
    const rows = rowsOf(t.text);
    const spans = rows
      .map((r, i) => `<tspan x="0" dy="${i ? 1.2 : rowEm(v, rows.length, 0)}em">${esc(r)}</tspan>`)
      .join("");
    out.push(
      `<text transform="translate(${n(t.at[0])},${n(t.at[1])}) rotate(${n(t.angle)})" font-size="${s.size}" text-anchor="${anchor}" fill="#000" stroke="#fff" stroke-width="0.6" paint-order="stroke">${spans}</text>`,
    );
  }
  out.push(`</g>`, `<rect x="0.175" y="0.175" width="${n(s.w - 0.35)}" height="${n(s.h - 0.35)}" fill="none" stroke="#000" stroke-width="0.35"/>`, `</svg>`);
  return out.join("\n");
}

// ---- PDF (one page, Helvetica) ----
// Helvetica advance widths for ASCII 32..126, per 1000 units.
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const MM = 72 / 25.4;

export function toPdf(s: Sheet): Blob {
  const f = (v: number) => v.toFixed(3);
  const W = s.w * MM;
  const H = s.h * MM;
  const size = s.size * MM;
  const enc = (t: string) =>
    [...t]
      .map((c) => {
        const k = c.charCodeAt(0);
        const ch = k < 32 ? "" : k > 255 ? "?" : c;
        return ch === "(" || ch === ")" || ch === "\\" ? `\\${ch}` : ch;
      })
      .join("");
  const width = (t: string) =>
    ([...t].reduce((a, c) => a + (c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 126 ? HELV[c.charCodeAt(0) - 32] : 556), 0) / 1000) * size;
  const X = (mm: number) => f(mm * MM);
  const Y = (mm: number) => f(H - mm * MM);

  const c: string[] = [`1 g 0 0 ${f(W)} ${f(H)} re f`, `0 0 ${f(W)} ${f(H)} re W n`, "1 J 1 j"];
  const img = s.image;
  const jpeg = img ? atob(img.url.split(",")[1]) : "";
  if (img) c.push(`q ${f(img.w * MM)} 0 0 ${f(img.h * MM)} ${X(img.x)} ${f(H - (img.y + img.h) * MM)} cm /Im1 Do Q`);
  for (const p of s.paths) {
    if (p.pts.length < 2) continue;
    c.push(`${f(p.grey)} G ${f(p.width * MM)} w`);
    p.pts.forEach(([x, y], i) => c.push(`${X(x)} ${Y(y)} ${i ? "l" : "m"}`));
    c.push("S");
  }
  c.push("0 g");
  for (const t of s.texts) {
    const { v, anchor } = align(t.align);
    const rows = rowsOf(t.text);
    const a = (t.angle * Math.PI) / 180;
    const [ex, ey] = [Math.cos(a), Math.sin(a)]; // text direction on the page (y down)
    rows.forEach((row, i) => {
      const w = width(row);
      const dx = anchor === "start" ? 0 : anchor === "end" ? -w : -w / 2;
      const dy = rowEm(v, rows.length, i) * size;
      const px = t.at[0] + (dx * ex - dy * ey) / MM;
      const py = t.at[1] + (dx * ey + dy * ex) / MM;
      c.push(`BT /F1 ${f(size)} Tf ${f(ex)} ${f(-ey)} ${f(ey)} ${f(ex)} ${X(px)} ${Y(py)} Tm (${enc(row)}) Tj ET`);
    });
  }
  c.push(`0 G ${f(0.35 * MM)} w ${f(0.175 * MM)} ${f(0.175 * MM)} ${f(W - 0.35 * MM)} ${f(H - 0.35 * MM)} re S`);
  const content = c.join("\n");

  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >>${img ? " /XObject << /Im1 6 0 R >>" : ""} >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  if (img) {
    objs.push(
      `<< /Type /XObject /Subtype /Image /Width ${img.px[0]} /Height ${img.px[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n${jpeg}\nendstream`,
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([Uint8Array.from(pdf, (ch) => ch.charCodeAt(0) & 255)], { type: "application/pdf" });
}

export function download(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}