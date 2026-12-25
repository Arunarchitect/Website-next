// app/diary/Doodle.tsx - the drawing layer on top of the page
"use client";

import { useCallback, useLayoutEffect, useRef, type PointerEvent } from "react";
import type { Stroke } from "./api";
import { PAPER_H, PAPER_W, drawStroke, hits } from "./paper";

type Props = {
  strokes: Stroke[];
  scale: number;
  tool: "write" | "draw" | "erase"; // write = look only
  color: string;
  width: number;
  onChange: (strokes: Stroke[]) => void;
};

export default function Doodle({ strokes, scale, tool, color, width, onChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const active = useRef<Stroke | null>(null); // being drawn
  const kept = useRef<Stroke[]>(strokes); // what is left while erasing
  const lastPen = useRef(-Infinity);

  const redraw = useCallback((list: Stroke[]) => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.setTransform(el.width / PAPER_W, 0, 0, el.height / PAPER_H, 0, 0);
    list.forEach((s) => drawStroke(ctx, s));
  }, []);

  useLayoutEffect(() => {
    const el = canvas.current!;
    const k = scale * Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(PAPER_W * k);
    const h = Math.round(PAPER_H * k);
    if (el.width !== w || el.height !== h) {
      el.width = w;
      el.height = h;
    }
    kept.current = strokes;
    redraw(strokes);
  }, [strokes, scale, redraw]);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * PAPER_W, ((e.clientY - r.top) / r.height) * PAPER_H];
  };

  const erase = (x: number, y: number) => {
    const left = kept.current.filter((s) => !hits(s, x, y, 7));
    if (left.length !== kept.current.length) {
      kept.current = left;
      redraw(left);
    }
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType === "pen") lastPen.current = e.timeStamp;
    // a hand resting on the screen while a stylus is in use is not a drawing
    if (e.pointerType === "touch" && e.timeStamp - lastPen.current < 1000) return;
    if (pointer.current !== null || e.button !== 0) return;
    pointer.current = e.pointerId;
    canvas.current!.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    if (tool === "erase") return erase(x, y);
    active.current = { c: color, w: width, p: [Math.round(x * 10), Math.round(y * 10)] };
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer.current) return;
    if (e.pointerType === "pen") lastPen.current = e.timeStamp;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const points = (events.length ? events : [e.nativeEvent]).map(at);
    if (tool === "erase") return points.forEach(([x, y]) => erase(x, y));

    const s = active.current;
    if (!s) return;
    const before = s.p.length / 2;
    for (const [fx, fy] of points) {
      const x = Math.round(fx * 10);
      const y = Math.round(fy * 10);
      // points closer than 0.8 units add nothing but size
      if (Math.hypot(x - s.p[s.p.length - 2], y - s.p[s.p.length - 1]) >= 8) s.p.push(x, y);
    }
    if (s.p.length / 2 > before) drawStroke(canvas.current!.getContext("2d")!, s, before);
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    if (tool === "erase") {
      if (kept.current !== strokes) onChange(kept.current);
    } else if (active.current) onChange([...strokes, active.current]);
    active.current = null;
  };

  // two fingers started to zoom or scroll: forget the half-made stroke
  const cancel = (e: PointerEvent) => {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    active.current = null;
    kept.current = strokes;
    redraw(strokes);
  };

  return (
    <canvas
      ref={canvas}
      className="dy-canvas"
      data-tool={tool}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
    />
  );
}
