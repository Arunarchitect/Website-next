"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { useIfcViewer } from "./useIfcViewer";
import SunPanel from "./SunPanel";
import StatsPanel from "./StatsPanel";
import { ELEC_KINDS } from "./electrical";
import LinearLegend from "./LinearLegend";
import RoomPicker from "./RoomPicker";
import type { ElecRoom, ElecStyle } from "./ifc-utils";
import type { Api } from "./ifc-utils";
import {
  BOX_AXES,
  KIND_ORDER,
  MODE_HELP,
  SECTION_AXES,
  SPEED_LABELS,
  VIEWS,
  ZOOM_BUTTON_RATE,
} from "./ifc-utils";

// ---- On-screen joystick: x (right) and y (forward) in -1..1 ----
function Joystick({
  onMove,
  lifted,
}: {
  onMove: (x: number, y: number) => void;
  lifted: boolean;
}) {
  const baseRef = useRef<HTMLDivElement>(null);
  const idRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const update = (e: RPointerEvent<HTMLDivElement>) => {
    const r = baseRef.current!.getBoundingClientRect();
    const R = r.width / 2;
    let dx = e.clientX - (r.left + R);
    let dy = e.clientY - (r.top + R);
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    setKnob({ x: dx, y: dy });
    const nx = dx / R;
    const ny = dy / R;
    const dead = Math.hypot(nx, ny) < 0.12;
    onMove(dead ? 0 : nx, dead ? 0 : -ny); // stick up = forward
  };
  const release = () => {
    idRef.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={baseRef}
      className={`ifc-joy ${lifted ? "lift" : ""}`}
      aria-label="Move"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        idRef.current = e.pointerId;
        update(e);
      }}
      onPointerMove={(e) => {
        if (idRef.current === e.pointerId) update(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div
        className="ifc-joy-knob"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
    </div>
  );
}

// ---- Two-handle range slider: lo and hi are fractions 0..1 ----
function DualRange({
  lo,
  hi,
  onChange,
}: {
  lo: number;
  hi: number;
  onChange: (lo: number, hi: number) => void;
}) {
  const GAP = 0.02; // keeps the box from collapsing to nothing
  return (
    <div className="ifc-dual">
      <div className="ifc-dual-track" />
      <div
        className="ifc-dual-fill"
        style={{ left: `${lo * 100}%`, right: `${(1 - hi) * 100}%` }}
      />
      <input
        type="range"
        min={0}
        max={1}
        step={0.005}
        value={lo}
        aria-label="Minimum"
        style={{ zIndex: lo > 0.9 ? 5 : 3 }}
        onChange={(e) =>
          onChange(Math.min(Number(e.target.value), hi - GAP), hi)
        }
      />
      <input
        type="range"
        min={0}
        max={1}
        step={0.005}
        value={hi}
        aria-label="Maximum"
        style={{ zIndex: 4 }}
        onChange={(e) =>
          onChange(lo, Math.max(Number(e.target.value), lo + GAP))
        }
      />
    </div>
  );
}

export default function IfcViewer({
  file,
  compact = false,
  onApi,
}: {
  file: File;
  compact?: boolean; // embedded (dashboard): model and zoom rail only
  onApi?: (api: Api | null) => void;
}) {
  const v = useIfcViewer(file);
  const { apiRef, selection, panel, mode, section } = v;
  // Space stats callbacks: stable, so the panel does not reload or re-colour on every render.
  const loadStats = useCallback(async () => (await apiRef.current?.stats()) ?? null, [apiRef]);
  const showStatsIds = useCallback((ids: number[], iso: boolean) => apiRef.current?.showIds(ids, iso), [apiRef]);
  const zoneColors = useCallback(
    (m: Map<number, [number, number, number, number]> | null) => apiRef.current?.zoneColors(m),
    [apiRef],
  );
  const showAll = useCallback(() => apiRef.current?.showAll(), [apiRef]);
  const isolate3d = useCallback((ids: number[] | null) => apiRef.current?.isolate3d(ids), [apiRef]);

  // UI-only state
  const [drawingQuery, setDrawingQuery] = useState("");
  const [blankWalls, setBlankWalls] = useState(true); // electrician's PDF
  const [makingPdf, setMakingPdf] = useState<"" | ElecStyle>("");
  const [askRooms, setAskRooms] = useState<{ style: ElecStyle; rooms: ElecRoom[] } | null>(null);
  const [pdfRooms, setPdfRooms] = useState<Set<number> | null>(null); // ticked last time
    const [query, setQuery] = useState("");
  const [found, setFound] = useState<number | null>(null);
  const runSearch = async () => {
    if (!query.trim()) return;
    setFound(null);
    setFound((await apiRef.current?.search(query)) ?? 0);
  };
  const addTerm = (t: string) =>
    setQuery((q) => (q.trim() ? `${q.trim()}, ${t}` : t));

  const ready = !v.progress && !v.error;
  // Hand the viewer API to a host page (the dashboard) once the model is ready.
  useEffect(() => {
    if (!onApi) return;
    onApi(ready ? apiRef.current : null);
    return () => onApi(null);
  }, [ready, onApi, apiRef]);
  const walkingish = mode === "walk" || mode === "fly";
  const ex = v.explain;
  const hasHidden = v.hiddenInfo.hidden > 0 || v.hiddenInfo.isolated;
    // ---- Full-screen game mode (Walk / Fly) ----
  const wrapRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const enterFull = () => {
    apiRef.current?.clear();
    v.setPanel(null);
    setFull(true);
    // Real browser full screen where supported (not iPhone Safari; the CSS fallback covers it)
    wrapRef.current?.requestFullscreen?.().catch(() => {});
  };
  const exitFull = () => {
    setFull(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  // Esc / browser exit
  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);
  // Leaving Walk/Fly leaves full screen
  useEffect(() => {
    if (full && !walkingish) {
      setFull(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  }, [full, walkingish]);
  // Taps on the model must not open panels while in full screen
  useEffect(() => {
    if (full && panel) v.setPanel(null);
  }, [full, panel, v.setPanel]);

  const holdZoom = (dir: 1 | -1) =>
    apiRef.current?.zoomRate(dir * ZOOM_BUTTON_RATE);
  const stopZoom = () => apiRef.current?.zoomRate(0);
  const holdVertical = (val: number) => apiRef.current?.setVertical(val);

  return (
        <div
      ref={wrapRef}
      className={`ifc-canvas-wrap ${full ? "ifc-full" : ""} ${compact ? "ifc-compact" : ""}`}
    >
      <div ref={v.hostRef} className="ifc-canvas-host" />

      {ready && (
        <>
          {/* Mode switcher + caption */}
          <div
            className="ifc-modes ifc-glass"
            role="group"
            aria-label="Navigation mode"
          >
            {(["orbit", "pan", "walk", "fly"] as const).map((m) => (
              <button
                key={m}
                className={`ifc-mode ${mode === m ? "on" : ""}`}
                aria-pressed={mode === m}
                onClick={() => v.changeMode(m)}
              >
                {m === "orbit"
                  ? "Orbit"
                  : m === "pan"
                    ? "Pan"
                    : m === "walk"
                      ? "Walk"
                      : "Fly"}
              </button>
            ))}
          </div>
          {/* Help and whatever is currently switched on */}
          <div className="ifc-status">
            <button
              className="ifc-chip ifc-help-btn"
              aria-label="Help"
              title={MODE_HELP[mode]}
              onClick={() => v.togglePanel("help")}
            >
              ?
            </button>
            {walkingish && (
              <button className="ifc-chip ifc-speed" onClick={v.cycleSpeed}>
                Speed: {SPEED_LABELS[v.speedIdx]}
              </button>
            )}
            {hasHidden && (
              <button
                className="ifc-chip on"
                title="Show all hidden (Alt+H)"
                onClick={() => apiRef.current?.showAll()}
              >
                {v.hiddenInfo.isolated
                  ? "Isolated"
                  : `${v.hiddenInfo.hidden} hidden`}{" "}
                · Show all
              </button>
            )}
            {section.on && panel !== "section" && (
              <button
                className="ifc-chip on"
                aria-label="Clear section"
                title="Clear section"
                onClick={() => v.updateSection({ on: false })}
              >
                Section ✕
              </button>
            )}
          </div>

          {/* Top-right menus */}
          <div className="ifc-menus">
                        <button
              className={`ifc-round ifc-glass ${panel === "search" ? "on" : ""}`}
              onClick={() => v.togglePanel("search")}
              aria-label="Search"
            >
              <span className="g">⌕</span>
              <span className="t">Search</span>
            </button>
            <button
              className={`ifc-round ifc-glass ${panel === "views" ? "on" : ""}`}
              onClick={() => v.togglePanel("views")}
              aria-label="Views"
            >
              <span className="g">◫</span>
              <span className="t">Views</span>
            </button>
            <button
              className={`ifc-round ifc-glass ${panel === "layers" ? "on" : ""}`}
              onClick={() => v.togglePanel("layers")}
              aria-label="Layers"
            >
              <span className="g">☰</span>
              <span className="t">Layers</span>
            </button>
            <button
              className={`ifc-round ifc-glass ${panel === "section" || section.on ? "on" : ""}`}
              onClick={() => {
                if (panel !== "section" && !section.on)
                  v.updateSection({ on: true });
                v.togglePanel("section");
              }}
              aria-label="Section"
            >
              <span className="g">✂</span>
              <span className="t">Section</span>
            </button>
            <button
              className={`ifc-round ifc-glass ${panel === "sun" || v.sun.on ? "on" : ""}`}
              onClick={() => {
                if (panel !== "sun" && !v.sun.on) v.updateSun({ on: true });
                v.togglePanel("sun");
              }}
              aria-label="Sun"
            >
              <span className="g">☀</span>
              <span className="t">Sun</span>
            </button>
            <button
              className={`ifc-round ifc-glass ${panel === "stats" ? "on" : ""}`}
              onClick={() => v.togglePanel("stats")}
              aria-label="Space stats"
            >
              <span className="g">▦</span>
              <span className="t">Stats</span>
            </button>
            {v.elecAny && (
              <button
                className={`ifc-round ifc-glass ${panel === "electrical" || v.elec.on ? "on" : ""}`}
                onClick={() => {
                  if (panel !== "electrical" && !v.elec.on)
                    v.updateElec({ on: true });
                  v.togglePanel("electrical");
                }}
                aria-label="Electrical labels"
              >
                <span className="g">⚡</span>
                <span className="t">Electrical</span>
              </button>
            )}
            {v.drawingList.length > 0 && (
              <button
                className={`ifc-round ifc-glass ${panel === "drawings" ? "on" : ""}`}
                onClick={() => v.togglePanel("drawings")}
                aria-label="Drawings"
              >
                <span className="g">▭</span>
                <span className="t">Drawings</span>
              </button>
            )}
          </div>
          {/* One rail: view, zoom, undo */}
          <div className="ifc-zoom ifc-glass" role="group" aria-label="View and history">
            <button
              className="ifc-zbtn"
              aria-label="Home view"
              title="Home (0)"
              onClick={() => apiRef.current?.home()}
            >
              ⌂
            </button>
            <button
              className="ifc-zbtn"
              aria-label="Fit all"
              title="Fit all (1)"
              onClick={() => apiRef.current?.fitAll()}
            >
              ⤢
            </button>
            {walkingish && (
              <button
                className="ifc-zbtn"
                aria-label="Full screen"
                title="Full screen"
                onClick={enterFull}
              >
                ⛶
              </button>
            )}
            {/* Touch screens pinch instead */}
            {([1, -1] as const).map((dir) => (
              <button
                key={dir}
                className="ifc-zbtn ifc-zstep"
                aria-label={dir === 1 ? "Zoom in" : "Zoom out"}
                title={dir === 1 ? "Zoom in (hold)" : "Zoom out (hold)"}
                onPointerDown={() => holdZoom(dir)}
                onPointerUp={stopZoom}
                onPointerLeave={stopZoom}
                onPointerCancel={stopZoom}
              >
                {dir === 1 ? "＋" : "－"}
              </button>
            ))}
            <i className="ifc-sep" />
            <button
              className="ifc-zbtn"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={v.history.undo === 0}
              onClick={() => apiRef.current?.undo()}
            >
              ↶
            </button>
            <button
              className="ifc-zbtn"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              disabled={v.history.redo === 0}
              onClick={() => apiRef.current?.redo()}
            >
              ↷
            </button>
          </div>

          {/* Walk / Fly controls */}
          {walkingish && (
            <Joystick
              lifted={!!selection}
              onMove={(x, y) => apiRef.current?.setMove(x, y)}
            />
          )}
          {/* Explain the view, or identify what you look at */}
          {walkingish && (
            <div
              className={`ifc-exbar ifc-glass ${selection ? "lift" : ""}`}
              role="group"
              aria-label="Explain"
            >
              {ex.phase === "off" ? (
                <>
                  <button
                    className="ifc-act"
                    title="Label the objects in view, one by one"
                    onClick={() => apiRef.current?.explain("play")}
                  >
                    Explain
                  </button>
                  <button
                    className={`ifc-act ${ex.identify ? "on" : ""}`}
                    aria-pressed={ex.identify}
                    title="Label the object you point at"
                    onClick={() => apiRef.current?.identify(!ex.identify)}
                  >
                    Identify
                  </button>
                </>
              ) : (
                <>
                  <span className="ifc-excount" aria-live="polite">
                    {ex.phase === "scanning"
                      ? "Looking…"
                      : `${ex.shown} / ${ex.total}`}
                  </span>
                  {ex.phase === "playing" && (
                    <button
                      className="ifc-act"
                      aria-label="Pause"
                      title="Pause"
                      onClick={() => apiRef.current?.explain("pause")}
                    >
                      ❚❚
                    </button>
                  )}
                  {ex.phase === "paused" && (
                    <button
                      className="ifc-act"
                      aria-label="Continue"
                      title="Continue"
                      onClick={() => apiRef.current?.explain("play")}
                    >
                      ▶
                    </button>
                  )}
                  {(ex.phase === "playing" || ex.phase === "paused") && (
                    <button
                      className="ifc-act"
                      aria-label="Next"
                      title="Next"
                      onClick={() => apiRef.current?.explain("next")}
                    >
                      ❯
                    </button>
                  )}
                  {ex.phase === "done" && (
                    <button
                      className="ifc-act"
                      aria-label="Replay"
                      title="Replay"
                      onClick={() => apiRef.current?.explain("replay")}
                    >
                      ↻
                    </button>
                  )}
                  <button
                    className="ifc-act"
                    aria-label="Close explanation"
                    title="Close"
                    onClick={() => apiRef.current?.explain("close")}
                  >
                    ✕
                  </button>
                </>
              )}
              {ex.canSpeak && (
                <button
                  className={`ifc-act ${ex.voice ? "on" : ""}`}
                  aria-label="Read aloud"
                  aria-pressed={ex.voice}
                  title={ex.voice ? "Speaker on" : "Speaker off"}
                  onClick={() => apiRef.current?.voice(!ex.voice)}
                >
                  {ex.voice ? "🔊" : "🔇"}
                </button>
              )}
            </div>
          )}
          {mode === "fly" && (
            <div className={`ifc-vert ${selection ? "lift" : ""}`}>
              <button
                className="ifc-vbtn ifc-glass"
                aria-label="Rise"
                onPointerDown={() => holdVertical(1)}
                onPointerUp={() => holdVertical(0)}
                onPointerLeave={() => holdVertical(0)}
                onPointerCancel={() => holdVertical(0)}
              >
                ▲
              </button>
              <button
                className="ifc-vbtn ifc-glass"
                aria-label="Sink"
                onPointerDown={() => holdVertical(-1)}
                onPointerUp={() => holdVertical(0)}
                onPointerLeave={() => holdVertical(0)}
                onPointerCancel={() => holdVertical(0)}
              >
                ▼
              </button>
            </div>
          )}
                    {/* Exit full screen: small and faint so it stays out of the way */}
          {full && (
            <button
              className="ifc-fullexit"
              aria-label="Exit full screen"
              onClick={exitFull}
            >
              ✕
            </button>
          )}
          {/* First-use hint */}
          {v.hint && !selection && !walkingish && (
            <div className="ifc-hint ifc-glass">
              Drag to rotate · Pinch to zoom · Double-tap an object to zoom to
              it
            </div>
          )}

          {/* Selection bar */}
          {selection && (
            <div className="ifc-selbar ifc-glass">
              <div className="ifc-selname">{selection.name}</div>
              <div className="ifc-selactions">
                <button
                  className="ifc-act"
                  onClick={() => apiRef.current?.focus()}
                >
                  Focus
                </button>
                <button
                  className="ifc-act"
                  onClick={() => apiRef.current?.isolate()}
                >
                  Isolate
                </button>
                <button
                  className="ifc-act"
                  onClick={() => apiRef.current?.hide()}
                >
                  Hide
                </button>
                <button
                  className={`ifc-act ${panel === "info" ? "on" : ""}`}
                  onClick={() => v.togglePanel("info")}
                >
                  Info
                </button>
                <button
                  className="ifc-act ifc-x"
                  aria-label="Deselect"
                  onClick={() => apiRef.current?.clear()}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Electrical labels (no backdrop, so you can walk with the panel open) */}
          {panel === "electrical" && (
            <div className="ifc-secbar ifc-glass">
              <div className="ifc-sec-head">
                <span>Electrical labels</span>
                <div className="ifc-sec-head-r">
                  <button
                    className="ifc-sec-toggle"
                    role="switch"
                    aria-checked={v.elec.on}
                    aria-label="Electrical labels on or off"
                    onClick={() => v.updateElec({ on: !v.elec.on })}
                  >
                    <span className={`ifc-switch ${v.elec.on ? "on" : ""}`}>
                      <i />
                    </span>
                  </button>
                  <button
                    className="ifc-act ifc-x"
                    aria-label="Close"
                    onClick={() => v.setPanel(null)}
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div>
                {ELEC_KINDS.map(({ id, label }) => (
                  <button
                    key={id}
                    className="ifc-row"
                    role="switch"
                    aria-checked={v.elec.kinds[id]}
                    onClick={() =>
                      v.updateElec({
                        kinds: { ...v.elec.kinds, [id]: !v.elec.kinds[id] },
                      })
                    }
                  >
                    <span>
                      {label}
                      {v.elecData && (
                        <small>{v.elecData.counts[id]} in this model</small>
                      )}
                    </span>
                    <span className={`ifc-switch ${v.elec.kinds[id] ? "on" : ""}`}>
                      <i />
                    </span>
                  </button>
                ))}
                <button
                  className="ifc-row"
                  role="switch"
                  aria-checked={v.elec.comments}
                  onClick={() => v.updateElec({ comments: !v.elec.comments })}
                >
                  <span>Comments</span>
                  <span className={`ifc-switch ${v.elec.comments ? "on" : ""}`}>
                    <i />
                  </span>
                </button>
                <button
                  className="ifc-row"
                  role="switch"
                  aria-checked={v.elec.sides}
                  onClick={() => v.updateElec({ sides: !v.elec.sides })}
                >
                  <span>
                    Side distances
                    <small>Along the wall; from the walls for ceiling lights and fans</small>
                  </span>
                  <span className={`ifc-switch ${v.elec.sides ? "on" : ""}`}>
                    <i />
                  </span>
                </button>
                <button
                  className="ifc-row"
                  role="switch"
                  aria-checked={v.elec.lengths}
                  onClick={() => v.updateElec({ lengths: !v.elec.lengths })}
                >
                  <span>
                    Strip and track light lengths
                    <small>On the labels and in both PDFs</small>
                  </span>
                  <span className={`ifc-switch ${v.elec.lengths ? "on" : ""}`}>
                    <i />
                  </span>
                </button>
                {v.elecData && v.elecData.linear.lights.length > 0 && (
                  <LinearLegend data={v.elecData.linear} lengths={v.elec.lengths} />
                )}
              </div>
              <div className="ifc-sec-row">
                <span className="ifc-sec-label">Height to</span>
                {(["centre", "bottom"] as const).map((f) => (
                  <button
                    key={f}
                    className={`ifc-act ${v.elec.from === f ? "on" : ""}`}
                    aria-pressed={v.elec.from === f}
                    onClick={() => v.updateElec({ from: f })}
                  >
                    {f === "centre" ? "Centre" : "Bottom"}
                  </button>
                ))}
              </div>
              {/* Flat colour pictures of every wall and ceiling, as A3 sheets */}
              <div>
                <div className="ifc-gtitle">Room pictures for the electrician</div>
                <button
                  className="ifc-row"
                  role="switch"
                  aria-checked={blankWalls}
                  onClick={() => setBlankWalls((b) => !b)}
                >
                  <span>
                    Walls without points
                    <small>Drawings only; off gives a shorter set</small>
                  </span>
                  <span className={`ifc-switch ${blankWalls ? "on" : ""}`}>
                    <i />
                  </span>
                </button>
                <div className="ifc-sec-row">
                  {(["flat", "perspective"] as const).map((style) => (
                    <button
                      key={style}
                      className="ifc-act"
                      disabled={makingPdf !== ""}
                      onClick={async () => {
                        const rooms = (await apiRef.current?.elecRooms()) ?? [];
                        if (rooms.length) setAskRooms({ style, rooms });
                      }}
                    >
                      {makingPdf === style ? "Making…" : style === "flat" ? "Drawings PDF" : "Perspective PDF"}
                    </button>
                  ))}
                </div>
              </div>
              {/* The level every height is measured from */}
              {v.elecData && v.elecData.floors.length > 0 && (
                <div>
                  <div className="ifc-gtitle">Finished floor level (FFL)</div>
                  {v.elecData.floors.map((f) => (
                    <div className="ifc-prop-row" key={f.id}>
                      <span>{f.name}</span>
                      <span>
                        {f.finish.toFixed(3)} m
                        {Math.abs(f.finish - f.storey) > 0.001 &&
                          ` (storey says ${f.storey.toFixed(3)})`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="ifc-meta">
                Heights are in mm. Only fixtures you can see are labelled: walk
                inside, or cut the model with Section.
              </div>
            </div>
          )}

          {/* Section controls (no backdrop, so the model stays interactive) */}
          {panel === "section" && (
            <div
              className="ifc-secbar ifc-glass"
            >
              <div className="ifc-sec-head">
                <span>Section</span>
                <div className="ifc-sec-head-r">
                  <button
                    className="ifc-sec-toggle"
                    role="switch"
                    aria-checked={section.on}
                    aria-label="Section on or off"
                    onClick={() => v.updateSection({ on: !section.on })}
                  >
                    <span className={`ifc-switch ${section.on ? "on" : ""}`}>
                      <i />
                    </span>
                  </button>
                  <button
                    className="ifc-act ifc-x"
                    aria-label="Close"
                    onClick={() => v.setPanel(null)}
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="ifc-sec-tabs">
                <button
                  className={`ifc-act ${section.mode === "plane" ? "on" : ""}`}
                  onClick={() => v.updateSection({ mode: "plane", on: true })}
                >
                  Single cut
                </button>
                <button
                  className={`ifc-act ${section.mode === "box" ? "on" : ""}`}
                  onClick={() => v.updateSection({ mode: "box", on: true })}
                >
                  Box
                </button>
              </div>

              {section.mode === "plane" ? (
                <>
                  <div className="ifc-sec-axes">
                    {SECTION_AXES.map((a) => (
                      <button
                        key={a.id}
                        className={`ifc-act ${section.axis === a.id ? "on" : ""}`}
                        onClick={() =>
                          v.updateSection({ axis: a.id, on: true })
                        }
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                  <div className="ifc-sec-slider">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={0.5}
                      value={section.pos}
                      aria-label="Cut position"
                      onChange={(e) =>
                        v.updateSection({
                          pos: Number(e.target.value),
                          on: true,
                        })
                      }
                    />
                    <span>{Math.round(section.pos)}%</span>
                  </div>
                  <button
                    className={`ifc-act ifc-sec-flip ${section.flip ? "on" : ""}`}
                    onClick={() =>
                      v.updateSection({ flip: !section.flip, on: true })
                    }
                  >
                    Flip side
                  </button>
                </>
              ) : (
                <>
                  {BOX_AXES.map((a) => (
                    <div className="ifc-sec-row" key={a.i}>
                      <span className="ifc-sec-label">{a.label}</span>
                      <DualRange
                        lo={section.lo[a.i]}
                        hi={section.hi[a.i]}
                        onChange={(lo, hi) => {
                          const nlo: [number, number, number] = [...section.lo];
                          const nhi: [number, number, number] = [...section.hi];
                          nlo[a.i] = lo;
                          nhi[a.i] = hi;
                          v.updateSection({ lo: nlo, hi: nhi, on: true });
                        }}
                      />
                    </div>
                  ))}
                  <div className="ifc-sec-btns">
                    <button
                      className="ifc-act"
                      disabled={!selection}
                      onClick={() => apiRef.current?.boxAroundSelection()}
                    >
                      Fit to selection
                    </button>
                    <button
                      className="ifc-act"
                      onClick={() =>
                        v.updateSection({ lo: [0, 0, 0], hi: [1, 1, 1] })
                      }
                    >
                      Reset box
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Sun and shadows (no backdrop either) */}
          {panel === "sun" && (
            <SunPanel
              sun={v.sun}
              source={v.source}
              onChange={v.updateSun}
              onSite={v.updateSite}
              onReset={v.resetSite}
              onFront={() => apiRef.current?.view("front")}
              onClose={() => v.setPanel(null)}
            />
          )}

          {panel === "stats" && (
            <StatsPanel
              file={file}
              load={loadStats}
              onShow={showStatsIds}
              onShowAll={showAll}
              onColors={zoneColors}
              onIsolate={isolate3d}
              onClose={() => v.setPanel(null)}
            />
          )}

          {/* Popovers */}
          {(panel === "views" ||
            panel === "layers" ||
            panel === "help" ||
            panel === "drawings") && (
            <div
              className="ifc-backdrop"
              onPointerDown={() => v.setPanel(null)}
            />
          )}

          {panel === "views" && (
            <div className="ifc-pop ifc-glass">
              <div className="ifc-pop-title">View from</div>
              <div className="ifc-grid">
                {VIEWS.map((view) => (
                  <button
                    key={view.id}
                    className="ifc-act"
                    onClick={() => {
                      apiRef.current?.view(view.id);
                      v.setPanel(null);
                    }}
                  >
                    {view.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {panel === "layers" && (
            <div className="ifc-pop ifc-glass">
              <div className="ifc-pop-title">Show or hide</div>
              {(
                [
                  ["openings", "Openings (voids)"],
                  ["spaces", "Spaces"],
                  ["types", "Type definitions (IfcTypeProduct)"],
                  ["demolished", "Demolished (Status = DEMOLISH)"],
                ] as const
              )
                .filter(([k]) => k !== "demolished" || v.counts.demolished > 0)
                .map(([k, label]) => (
                  <button
                    key={k}
                    className="ifc-row"
                    role="switch"
                    aria-checked={v.layers[k]}
                    onClick={() => v.toggleLayer(k)}
                  >
                    <span>
                      {label}
                      <small>
                        {v.counts[k] > 0
                          ? `${v.counts[k]} in this model`
                          : "none in this model"}
                      </small>
                    </span>
                    <span className={`ifc-switch ${v.layers[k] ? "on" : ""}`}>
                      <i />
                    </span>
                  </button>
                ))}
            </div>
          )}

          {panel === "drawings" &&
            (() => {
              const q = drawingQuery.trim().toLowerCase();
              const items = v.drawingList.filter(
                (d) => !q || d.name.toLowerCase().includes(q),
              );
              const groupOf = (k: string) =>
                KIND_ORDER.includes(k) ? k : "Other";
              return (
                <div className="ifc-pop ifc-glass ifc-drawings">
                  <div className="ifc-pop-title">
                    Drawings ({v.drawingList.length})
                  </div>
                  <input
                    className="ifc-search"
                    type="search"
                    placeholder="Search drawings…"
                    value={drawingQuery}
                    onChange={(e) => setDrawingQuery(e.target.value)}
                  />
                  {items.length === 0 && (
                    <div className="ifc-meta">No drawing matches.</div>
                  )}
                  {[...KIND_ORDER, "Other"].map((g) => {
                    const inGroup = items.filter((d) => groupOf(d.kind) === g);
                    if (inGroup.length === 0) return null;
                    return (
                      <div key={g} className="ifc-sub">
                        <div className="ifc-gtitle">
                          {g} · {inGroup.length}
                        </div>
                        <div className="ifc-dlist">
                          {inGroup.map((d) => (
                            <button
                              key={d.id}
                              className="ifc-act ifc-drow"
                              onClick={() => {
                                apiRef.current?.drawing(d.id);
                                v.setPanel(null);
                              }}
                            >
                              <span>{d.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
                      {panel === "search" && (
            <div className="ifc-pop ifc-glass ifc-searchpop">
              <div className="ifc-sec-head">
                <span>Search</span>
                <button
                  className="ifc-act ifc-x"
                  aria-label="Close"
                  onClick={() => v.setPanel(null)}
                >
                  ✕
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch();
                }}
              >
                <input
                  className="ifc-search"
                  type="text"
                  value={query}
                  placeholder="IfcWall, Name=*ext*, Material=concrete"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="ifc-sec-btns">
                  <button type="submit" className="ifc-act on">
                    Search
                  </button>
                  <button
                    type="button"
                    className="ifc-act"
                    onClick={() => {
                      setQuery("");
                      setFound(null);
                      apiRef.current?.clear();
                    }}
                  >
                    Clear
                  </button>
                </div>
              </form>
              <div className="ifc-chips">
                {[
                  ["Class", "IfcWall"],
                  ["Attribute", "Name="],
                  ["Property", "Pset_WallCommon.IsExternal="],
                  ["Material", "Material="],
                  ["Location", "Location="],
                  ["Type", "Type="],
                  ["Parent", "Parent="],
                  ["GlobalId", "GlobalId="],
                  ["Status", "Status=DEMOLISH"],
                ].map(([label, term]) => (
                  <button
                    key={label}
                    type="button"
                    className="ifc-act"
                    onClick={() => addTerm(term)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {found !== null && (
                <div className="ifc-meta">
                  {found === 0 ? "No matches." : `${found} found and selected.`}
                </div>
              )}
              <div className="ifc-meta">
                Comma = AND, + = OR group, !IfcDoor = exclude, * = wildcard,
                /regex/, and = != &gt; &lt; &gt;= &lt;=. A plain word searches
                by name. After a search, use Focus, Isolate or Hide in the bar
                at the bottom.
              </div>
            </div>
          )}

          {panel === "help" && (
            <div className="ifc-pop ifc-glass ifc-helpcard">
              <div className="ifc-pop-title">How to move around</div>
              <p>
                <b>Orbit</b>: drag to rotate. Tap an object, then drag, to
                rotate around it.
              </p>
              <p>
                <b>Pan</b>: drag to slide the view sideways.
              </p>
              <p>
                <b>Walk / Fly</b>: hold the stick to move, drag the model to
                look. Fly adds ▲▼ for height.
              </p>
              <p>
                <b>Jump</b> (Walk): click again in the air to go higher. Keep
                moving towards a low gap to dive through it. <b>Go through</b>{" "}
                passes the wall ahead and lands on whatever is behind it.
              </p>
              <p>
                <b>Explain</b> (Walk / Fly): stand still and the objects in view
                get labels one by one. Moving closes it. <b>Identify</b> labels
                whatever is at the crosshair or under the mouse. 🔊 reads the
                labels aloud.
              </p>
              <p>
                <b>Any mode</b>: pinch, scroll or use ＋ － to zoom. Two fingers
                drag to move.
              </p>
              <p>
                <b>Double-tap</b> an object to zoom to it, or empty space to go
                home.
              </p>
              <p>
                <b>Section</b>: cut the model with one slicing plane, or crop it
                with a resizable box.
              </p>
              <p>
                <b>Sun</b>: real sunlight and shadows for a date and time. Set
                the location and north once per model.
              </p>
              <p>
                <b>Drawers</b>: in Walk or Fly, tap the dot on a drawer or
                cupboard shutter to open or close it. Open all and Close all
                are at the top; ◉ hides the dots.
              </p>
                            <p className="ifc-keys">
                Desktop: right-drag pans · wheel zooms · F focus · H hide ·
                Shift+H hide others · I isolate · Alt+H show all · Ctrl+Z undo ·
                Ctrl+Shift+Z redo · 0 home · Esc deselect · W A S D move in
                Walk and Fly · E opens or closes the drawer you face, Shift+E closes all, in Walk.
              </p>
            </div>
          )}

          {/* Info sheet */}
          {panel === "info" && selection && (
            <aside className="ifc-sheet ifc-glass">
              <div className="ifc-sheet-head">
                <h3>{selection.name}</h3>
                <button
                  className="ifc-act ifc-x"
                  aria-label="Close info"
                  onClick={() => v.setPanel(null)}
                >
                  ✕
                </button>
              </div>
              <div className="gid">GlobalId: {selection.globalId}</div>
              {selection.ifcType && (
                <div className="gid">Class: {selection.ifcType}</div>
              )}
              {selection.psets.length === 0 && (
                <div className="ifc-meta">No properties on this object.</div>
              )}
              {selection.psets.map((s) => (
                <details key={s.name} open>
                  <summary>{s.name}</summary>
                  {s.properties.map((p) => (
                    <div className="ifc-prop-row" key={p.name}>
                      <span>{p.name}</span>
                      <span>{String(p.value ?? "-")}</span>
                    </div>
                  ))}
                </details>
              ))}
            </aside>
          )}
        </>
      )}

      {v.toast && <div className="ifc-toast">{v.toast}</div>}

      {askRooms && (
        <RoomPicker
          rooms={askRooms.rooms}
          style={askRooms.style}
          start={pdfRooms}
          onCancel={() => setAskRooms(null)}
          onDone={async (ids) => {
            const { style } = askRooms;
            setAskRooms(null);
            setPdfRooms(ids);
            setMakingPdf(style);
            await apiRef.current?.elecPdf(style, { blankWalls, lengths: v.elec.lengths }, ids);
            setMakingPdf("");
          }}
        />
      )}

      {v.progress && (
        <div className="ifc-overlay">
          <div className="ifc-spinner" />
          <div>{v.progress.label}</div>
          <div className="ifc-bar">
            <div
              className="ifc-bar-fill"
              style={{ width: `${v.progress.pct}%` }}
            />
          </div>
          <div className="ifc-meta">
            {Math.round(v.progress.pct)}% · {v.elapsed}s
          </div>
          {v.elapsed > 8 && (
            <div className="ifc-meta">
              Large models can take a minute on phones. Keep this tab open.
            </div>
          )}
        </div>
      )}

      {v.error && (
        <div className="ifc-overlay">
          <div className="ifc-error">{v.error}</div>
        </div>
      )}
    </div>
  );
}
