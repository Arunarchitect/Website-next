"use client";

import { useState } from "react";
import { clock, compass, dayOf, parsePlace, sunPosition, sunTimes } from "./sun";
import type { SunSite, SunSource, SunState } from "./sun";

const DAYS = [
  { label: "21 Mar", md: "03-21" },
  { label: "21 Jun", md: "06-21" },
  { label: "21 Dec", md: "12-21" },
];

export default function SunPanel({
  sun,
  source,
  onChange,
  onSite,
  onReset,
  onFront,
  onClose,
}: {
  sun: SunState;
  source: SunSource;
  onChange: (patch: Partial<SunState>) => void;
  onSite: (patch: Partial<SunSite>) => void;
  onReset: () => void;
  onFront: () => void;
  onClose: () => void;
}) {
  const [place, setPlace] = useState<string | null>(null); // text while typing
  const pos = sunPosition(sun);
  const times = sunTimes(sun);
  const lo = times ? Math.floor(times.rise) : 0;
  const hi = times ? Math.ceil(times.set) : 1439;
  const year = sun.day.slice(0, 4);
  const badPlace = place !== null && !parsePlace(place);
  const approx = source.place === "default" || source.north === "default";

  const now = () => {
    // The site's clock, not necessarily this device's.
    const d = new Date(Date.now() + sun.utc * 3600000);
    onChange({
      on: true,
      playing: false,
      day: d.toISOString().slice(0, 10),
      minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    });
  };

  return (
    <div className="ifc-secbar ifc-glass">
      <div className="ifc-sec-head">
        <span>Sun</span>
        <div className="ifc-sec-head-r">
          <button
            className="ifc-sec-toggle"
            role="switch"
            aria-checked={sun.on}
            aria-label="Sun on or off"
            onClick={() => onChange({ on: !sun.on, playing: false })}
          >
            <span className={`ifc-switch ${sun.on ? "on" : ""}`}>
              <i />
            </span>
          </button>
          <button className="ifc-act ifc-x" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>

      <div className="ifc-sec-slider">
        <button
          className={`ifc-act ifc-sun-play ${sun.playing ? "on" : ""}`}
          aria-label={sun.playing ? "Pause" : "Play the day"}
          title={sun.playing ? "Pause" : "Play the day"}
          onClick={() => onChange({ on: true, playing: !sun.playing })}
        >
          {sun.playing ? "❚❚" : "▶"}
        </button>
        <input
          type="range"
          min={lo}
          max={hi}
          step={1}
          value={Math.min(hi, Math.max(lo, sun.minutes))}
          aria-label="Time of day"
          aria-valuetext={clock(sun.minutes)}
          onChange={(e) =>
            onChange({ minutes: Number(e.target.value), on: true, playing: false })
          }
        />
        <span className="ifc-sun-time">{clock(sun.minutes)}</span>
      </div>
      <div className="ifc-meta">
        {times ? `Sunrise ${clock(times.rise)} · Sunset ${clock(times.set)} · ` : ""}
        {pos.altitude > 0
          ? `Sun ${Math.round(pos.altitude)}° high, from ${compass(pos.azimuth)}`
          : "Sun is below the horizon"}
      </div>

      <label className="ifc-sec-slider">
        Intensity
        <input
          type="range"
          min={0}
          max={3}
          step={0.05}
          value={sun.strength}
          title="Double-click for normal"
          onChange={(e) => onChange({ strength: Number(e.target.value), on: true })}
          onDoubleClick={() => onChange({ strength: 1 })}
        />
        <span className="ifc-sun-time">{Math.round(sun.strength * 100)}%</span>
      </label>

      <div className="ifc-sun-days">
        <input
          className="ifc-search"
          type="date"
          value={sun.day}
          aria-label="Date"
          onChange={(e) => e.target.value && onChange({ day: e.target.value, on: true })}
        />
        {DAYS.map((d) => (
          <button
            key={d.md}
            className={`ifc-act ${sun.day.endsWith(d.md) ? "on" : ""}`}
            onClick={() => onChange({ day: `${year}-${d.md}`, on: true })}
          >
            {d.label}
          </button>
        ))}
        <button
          className={`ifc-act ${sun.day === dayOf(new Date()) ? "on" : ""}`}
          title="Today, at the current time"
          onClick={now}
        >
          Now
        </button>
      </div>

      <button
        className="ifc-row"
        role="switch"
        aria-checked={sun.sky}
        onClick={() => onChange({ sky: !sun.sky })}
      >
        <span>
          Realistic
          <small>Sky background and soft corner shading</small>
        </span>
        <span className={`ifc-switch ${sun.sky ? "on" : ""}`}>
          <i />
        </span>
      </button>

      <details className="ifc-sun-site">
        <summary>
          Location and north
          {approx && <small> · not in this IFC, please check</small>}
        </summary>
        <label>
          Latitude, longitude
          <input
            className="ifc-search"
            type="text"
            placeholder="Paste from Google Maps"
            value={place ?? `${sun.lat.toFixed(4)}, ${sun.lon.toFixed(4)}`}
            aria-invalid={badPlace}
            onChange={(e) => {
              setPlace(e.target.value);
              const p = parsePlace(e.target.value);
              if (p) onSite(p);
            }}
            onBlur={() => setPlace(null)}
          />
          {badPlace && <small className="ifc-error">Use this form: 9.9312, 76.2673</small>}
        </label>
        <label>
          The Front view side faces {compass(sun.front)} ({Math.round(sun.front)}°)
          <input
            type="range"
            min={0}
            max={359}
            step={1}
            value={Math.round(sun.front) % 360}
            onChange={(e) => onSite({ front: Number(e.target.value) })}
          />
        </label>
        <label>
          Site clock: UTC {sun.utc >= 0 ? "+" : "−"}
          {Math.abs(sun.utc)} h
          <input
            type="range"
            min={-12}
            max={14}
            step={0.25}
            value={sun.utc}
            onChange={(e) => onSite({ utc: Number(e.target.value) })}
          />
        </label>
        <div className="ifc-sec-btns">
          <button className="ifc-act" onClick={onFront}>
            Show front
          </button>
          <button className="ifc-act" onClick={onReset}>
            Reset
          </button>
        </div>
      </details>
    </div>
  );
}
