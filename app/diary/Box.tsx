// app/diary/Box.tsx - the frame around anything that floats on the page: select it,
// drag it, turn and resize it. Used by pictures and text boxes.
"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import Icon from "./Icon";
import { PAPER_H, PAPER_W, clamp, round } from "./paper";

/** Place on the paper. h is missing for text, which is as high as its words need. */
export type Place = { x: number; y: number; w: number; h?: number; r: number };
/** While dragging, k is how much bigger the thing has become (1 = the same). */
export type Live = Place & { k: number };

type Props = {
  name: string; // for screen readers
  kind: "picture" | "text";
  place: Place;
  scale: number; // of the paper on the screen
  enabled: boolean;
  selected: boolean;
  editing?: boolean;
  corner?: boolean; // can be turned and scaled
  limits: [number, number]; // smallest and largest width
  settle?: (p: Live) => Live; // snaps to the ruled lines
  onSelect: () => void;
  onOpen?: () => void; // pressed when already selected
  onLeave: () => void;
  onMove: (p: Live) => void;
  onRemove: () => void;
  children: (p: Live) => ReactNode;
};

export default function Box({
  name, kind, place, scale, enabled, selected, editing, corner = true, limits,
  settle, onSelect, onOpen, onLeave, onMove, onRemove, children,
}: Props) {
  const onLine = !!settle;
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<((e: PointerEvent) => Live) | null>(null);
  const moved = useRef(false);
  const wasSelected = useRef(false);
  const [live, setLive] = useState<Live | null>(null);
  const at: Live = live ?? { ...place, k: 1 };

  /** Keeps the middle on the paper, so nothing gets lost. */
  const inside = (p: Live): Live => {
    const h = p.h ?? box.current!.offsetHeight;
    const kept = {
      ...p,
      x: clamp(p.x, -p.w / 2, PAPER_W - p.w / 2),
      y: clamp(p.y, -h / 2, PAPER_H - h / 2),
    };
    const s = settle ? settle(kept) : kept;
    return { ...s, x: round(s.x), y: round(s.y), w: round(s.w), r: round(s.r) };
  };

  const start = (e: PointerEvent, make: (e: PointerEvent) => Live) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = make;
  };

  const startMove = (e: PointerEvent) => {
    const { clientX, clientY } = e;
    start(e, (ev) =>
      inside({
        ...place,
        k: 1,
        x: place.x + (ev.clientX - clientX) / scale,
        y: place.y + (ev.clientY - clientY) / scale,
      }),
    );
  };

  const pressBox = (e: PointerEvent) => {
    wasSelected.current = selected;
    moved.current = false;
    // by touch, select first: otherwise scrolling past a thing would move it
    if (editing || !enabled || (!selected && e.pointerType !== "mouse")) return;
    startMove(e);
    box.current!.focus({ preventScroll: true });
    onSelect();
  };

  const startTurn = (e: PointerEvent) => {
    const b = box.current!.getBoundingClientRect(); // its middle doesn't move when turned
    const cx = b.left + b.width / 2;
    const cy = b.top + b.height / 2;
    const h = place.h ?? box.current!.offsetHeight;
    const polar = (ev: PointerEvent) => ({
      d: Math.max(1, Math.hypot(ev.clientX - cx, ev.clientY - cy)),
      a: (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI,
    });
    const from = polar(e);
    start(e, (ev) => {
      const to = polar(ev);
      const k = clamp(to.d / from.d, limits[0] / place.w, limits[1] / place.w);
      let turn = ((((place.r + to.a - from.a + 180) % 360) + 360) % 360) - 180;
      if (Math.abs(turn) < 3) turn = 0; // easy to set straight
      return inside({
        k,
        w: place.w * k,
        h: place.h && round(place.h * k),
        r: turn,
        x: place.x + (place.w * (1 - k)) / 2,
        y: place.y + (h * (1 - k)) / 2,
      });
    });
  };

  const startWidth = (e: PointerEvent) => {
    const { clientX, clientY } = e;
    const a = (place.r * Math.PI) / 180;
    start(e, (ev) => {
      const pull = ((ev.clientX - clientX) * Math.cos(a) + (ev.clientY - clientY) * Math.sin(a)) / scale;
      const w = clamp(place.w + pull, limits[0], limits[1]);
      const grown = (w - place.w) / 2;
      // the left side stays where it is, also when the box is turned
      return inside({ ...place, k: 1, w, x: place.x + grown * (Math.cos(a) - 1), y: place.y + grown * Math.sin(a) });
    });
  };

  const handlers = {
    onPointerMove: (e: PointerEvent) => {
      if (!drag.current) return;
      e.stopPropagation();
      moved.current = true;
      setLive(drag.current(e));
    },
    onPointerUp: (e: PointerEvent) => {
      if (!drag.current) return;
      e.stopPropagation();
      drag.current = null;
      if (live) onMove(live);
      setLive(null);
    },
    onPointerCancel: () => {
      drag.current = null;
      setLive(null);
    },
  };

  const key = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return; // typing inside
    const step = e.shiftKey ? 26 : 4;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (by) {
      const row = onLine ? 26 / Math.abs(by[1] || 26) : 1; // on the lines: one whole line at a time
      onMove(inside({ ...place, k: 1, x: place.x + by[0], y: place.y + by[1] * row }));
    }
    else if (e.key === "Delete" || e.key === "Backspace") onRemove();
    else if (e.key === "Enter" && onOpen) onOpen();
    else if (e.key === "Escape") onLeave();
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={box}
      className="dy-box"
      data-kind={kind}
      data-selected={selected || undefined}
      role="group"
      aria-label={`${name}. Arrow keys move it, Delete removes it.`}
      tabIndex={enabled ? 0 : -1}
      style={{ width: at.w, height: at.h, transform: `translate(${at.x}px, ${at.y}px) rotate(${at.r}deg)` }}
      onFocus={onSelect}
      onClick={() => {
        if (moved.current || editing || !enabled) return;
        if (wasSelected.current && onOpen) onOpen();
        else onSelect();
      }}
      onKeyDown={key}
      onPointerDown={pressBox}
      {...handlers}
    >
      {children(at)}
      {selected && (
        <>
          <button type="button" className="dy-handle dy-h-remove" aria-label={`Remove ${kind}`}
            onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => { e.stopPropagation(); onRemove(); }}>
            <Icon name="close" size={14} />
          </button>
          {kind === "text" && (
            <>
              <span className="dy-handle dy-h-move" title="Move" onPointerDown={(e) => { moved.current = true; startMove(e); }} {...handlers}>
                <Icon name="move" size={16} />
              </span>
              <span className="dy-handle dy-h-width" title="Change width" onPointerDown={(e) => { moved.current = true; startWidth(e); }} {...handlers} />
            </>
          )}
          {corner && (
            <span className="dy-handle dy-h-turn" title="Turn and resize" onPointerDown={(e) => { moved.current = true; startTurn(e); }} {...handlers} />
          )}
        </>
      )}
    </div>
  );
}
