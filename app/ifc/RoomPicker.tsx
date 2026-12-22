"use client";

// Asks which rooms go into the electrician's PDF. Everything is ticked at first.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ElecRoom, ElecStyle } from "./ifc-utils";

type Props = {
  rooms: ElecRoom[];
  style: ElecStyle;
  start: Set<number> | null; // ticked last time; null = all
  onCancel: () => void;
  onDone: (ids: Set<number>) => void;
};

export default function RoomPicker({ rooms, style, start, onCancel, onDone }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState(() => new Set(rooms.filter((r) => !start || start.has(r.id)).map((r) => r.id)));
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const storeys = useMemo(() => {
    const m = new Map<string, ElecRoom[]>();
    for (const r of rooms) m.set(r.storey, [...(m.get(r.storey) ?? []), r]);
    return [...m];
  }, [rooms]);
  const set = (ids: number[], on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  const all = rooms.map((r) => r.id);

  return (
    <dialog
      ref={dialog}
      className="ifc-rooms"
      aria-labelledby="ifc-rooms-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onKeyDown={(e) => e.stopPropagation()} // Space ticks a box here, it does not jump
      onClick={(e) => e.target === dialog.current && onCancel()} // outside the box
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (picked.size) onDone(picked);
        }}
      >
        <div className="ifc-rooms-head">
          <h3 id="ifc-rooms-title">Rooms in the {style === "flat" ? "drawings" : "perspective"} PDF</h3>
          <div className="ifc-meta">The cover and the key plans are always included.</div>
          <div className="ifc-rooms-tools">
            <button type="button" className="ifc-act" onClick={() => set(all, true)} disabled={picked.size === all.length}>
              Check all
            </button>
            <button type="button" className="ifc-act" onClick={() => set(all, false)} disabled={picked.size === 0}>
              Uncheck all
            </button>
          </div>
        </div>
        <div className="ifc-rooms-list">
          {storeys.map(([storey, list]) => {
            const ids = list.map((r) => r.id);
            const n = ids.filter((id) => picked.has(id)).length;
            return (
              <fieldset key={storey}>
                <label className="ifc-rooms-storey">
                  <input
                    type="checkbox"
                    checked={n === ids.length}
                    ref={(el) => {
                      if (el) el.indeterminate = n > 0 && n < ids.length;
                    }}
                    onChange={(e) => set(ids, e.target.checked)}
                  />
                  <span>{storey || "No storey"}</span>
                  <small>
                    {n} of {ids.length}
                  </small>
                </label>
                {list.map((r) => (
                  <label key={r.id}>
                    <input type="checkbox" checked={picked.has(r.id)} onChange={(e) => set([r.id], e.target.checked)} />
                    <span>
                      {r.no} {r.name}
                    </span>
                    <small>
                      {r.points} point{r.points === 1 ? "" : "s"}
                    </small>
                  </label>
                ))}
              </fieldset>
            );
          })}
        </div>
        <div className="ifc-rooms-foot">
          <button type="button" className="ifc-act" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="ifc-act on" disabled={picked.size === 0}>
            {picked.size === 0 ? "Check a room" : `Make PDF, ${picked.size} room${picked.size === 1 ? "" : "s"}`}
          </button>
        </div>
      </form>
    </dialog>
  );
}
