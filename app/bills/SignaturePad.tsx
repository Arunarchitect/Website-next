"use client";
// app/bills/SignaturePad.tsx — draw a signature with mouse / finger / stylus.
// Strokes are kept as points and exported as a cropped, smooth SVG (vector,
// transparent), so it prints sharp on the bill PDF.
import { useCallback, useEffect, useRef, useState } from "react";
import { C } from "../feecalc/feeCalcTypes";
import { Btn } from "./ui";

type Pt = [number, number];
type Stroke = Pt[];

const COLORS = [
  { id: "#111827", label: "Black" },
  { id: "#1a3a8f", label: "Blue" },
];
const WIDTHS = [
  { id: 1.8, label: "Thin" },
  { id: 2.6, label: "Medium" },
  { id: 3.6, label: "Thick" },
];
const HEIGHT = 200;

const r1 = (n: number) => Math.round(n * 10) / 10;

// smooth path through the points (quadratic curves via midpoints)
function pathD(s: Stroke): string {
  if (s.length === 0) return "";
  const [x0, y0] = s[0];
  if (s.length === 1) return `M${r1(x0)} ${r1(y0)}l0.01 0`;
  let d = `M${r1(x0)} ${r1(y0)}`;
  for (let i = 1; i < s.length - 1; i++) {
    const [x, y] = s[i];
    const [nx, ny] = s[i + 1];
    d += `Q${r1(x)} ${r1(y)} ${r1((x + nx) / 2)} ${r1((y + ny) / 2)}`;
  }
  const [lx, ly] = s[s.length - 1];
  return d + `L${r1(lx)} ${r1(ly)}`;
}

export function strokesToSvg(strokes: Stroke[], color: string, width: number): string | null {
  const pts = strokes.flat();
  if (pts.length === 0) return null;
  const pad = width * 2;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) + pad - minX;
  const h = Math.max(...ys) + pad - minY;
  const paths = strokes.map((s) => `<path d="${pathD(s)}"/>`).join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r1(minX)} ${r1(minY)} ${r1(w)} ${r1(h)}" ` +
    `width="${r1(w)}" height="${r1(h)}">` +
    `<g fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">` +
    paths + `</g></svg>`
  );
}

export default function SignaturePad({ onChange }: {
  /** called with the SVG text (or null when empty) whenever the drawing changes */
  onChange: (svg: string | null) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const [color, setColor] = useState(COLORS[1].id);
  const [width, setWidth] = useState(WIDTHS[1].id);
  const [size, setSize] = useState({ w: 600, h: HEIGHT });

  // keep the canvas as wide as its container
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: HEIGHT }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const redraw = useCallback((extra?: Stroke | null) => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== size.w * dpr || cv.height !== size.h * dpr) {
      cv.width = size.w * dpr;
      cv.height = size.h * dpr;
    }
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    // guide line
    ctx.strokeStyle = "#d1d5db";
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(24, size.h - 44);
    ctx.lineTo(size.w - 24, size.h - 44);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of extra ? [...strokes, extra] : strokes) {
      ctx.stroke(new Path2D(pathD(s)));
    }
  }, [strokes, color, width, size]);

  useEffect(() => { redraw(); }, [redraw]);
  useEffect(() => { onChange(strokesToSvg(strokes, color, width)); }, [strokes, color, width, onChange]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    current.current = [pos(e)];
    redraw(current.current);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const s = current.current;
    if (!s) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const r = e.currentTarget.getBoundingClientRect();
    for (const ev of events) {
      const p: Pt = [ev.clientX - r.left, ev.clientY - r.top];
      const [lx, ly] = s[s.length - 1];
      if (Math.hypot(p[0] - lx, p[1] - ly) >= 1.5) s.push(p);
    }
    redraw(s);
  }
  function up() {
    const s = current.current;
    current.current = null;
    if (s && s.length) setStrokes((prev) => [...prev, s]);
  }

  const empty = strokes.length === 0;

  return (
    <div>
      <div ref={wrapRef} style={{
        position: "relative", border: `1.5px dashed ${C.borderMd}`, borderRadius: 8,
        background: "#fff", overflow: "hidden",
      }}>
        <canvas
          ref={canvasRef}
          aria-label="Signature drawing area"
          style={{ width: size.w, height: size.h, display: "block", touchAction: "none", cursor: "crosshair" }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        {empty && (
          <div style={{
            position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
            pointerEvents: "none", fontSize: 13, color: C.t4,
          }}>
            Sign here with your mouse, finger or stylus
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
        <span style={{ fontSize: 12, color: C.t3, fontWeight: 600 }}>Ink</span>
        {COLORS.map((c) => (
          <button key={c.id} type="button" onClick={() => setColor(c.id)} aria-label={c.label} title={c.label}
            style={{
              width: 22, height: 22, borderRadius: "50%", background: c.id, cursor: "pointer",
              border: color === c.id ? `3px solid ${C.amberBd}` : `1px solid ${C.border}`,
            }} />
        ))}
        <span style={{ fontSize: 12, color: C.t3, fontWeight: 600, marginLeft: 8 }}>Pen</span>
        {WIDTHS.map((w) => (
          <Btn key={w.id} onClick={() => setWidth(w.id)}
            style={width === w.id ? { borderColor: C.amber, color: C.amber } : undefined}>
            {w.label}
          </Btn>
        ))}
        <span style={{ flex: 1 }} />
        <Btn disabled={empty} onClick={() => setStrokes((p) => p.slice(0, -1))}>Undo</Btn>
        <Btn kind="danger" disabled={empty} onClick={() => setStrokes([])}>Clear</Btn>
      </div>
    </div>
  );
}
