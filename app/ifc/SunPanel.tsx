"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addMonths,
  clock,
  compass,
  dayOf,
  lonLatToPx,
  monthLabel,
  parsePlace,
  placeName,
  pxToLonLat,
  sunPathPlan,
  sunPosition,
  sunTimes,
} from "./sun";
import type { HeatMode, PlaceName, SunSite, SunSource, SunState } from "./sun";
import { HEAT_GRADIENT, HEAT_SCALE } from "./heat";

const DAYS = [
  { label: "21 Mar", md: "03-21" },
  { label: "21 Jun", md: "06-21" },
  { label: "21 Dec", md: "12-21" },
];

const RAD = Math.PI / 180;
const MAP_H = 200;

// Place name for the site, from OpenStreetMap. Debounced: Nominatim allows 1 request a second.
function usePlaceName(lat: number, lon: number) {
  const [state, setState] = useState<{ busy: boolean; place: PlaceName | null; failed: boolean }>({
    busy: false,
    place: null,
    failed: false,
  });
  const la = lat.toFixed(4);
  const lo = lon.toFixed(4);
  useEffect(() => {
    const ctl = new AbortController();
    setState((s) => ({ ...s, busy: true, failed: false }));
    const t = setTimeout(() => {
      placeName(Number(la), Number(lo), ctl.signal)
        .then((place) => setState({ busy: false, place, failed: false }))
        .catch((e) => {
          if ((e as Error).name !== "AbortError") setState({ busy: false, place: null, failed: true });
        });
    }, 800);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [la, lo]);
  return state;
}

// OSM map of the site with the sun drawn on it in plan:
// the day's sun path (sun overhead = centre, horizon = ring), the June and December
// paths for reference, sunrise/sunset directions, the sun now, and which way Front faces.
function SiteMap({
  sun,
  onPick,
}: {
  sun: SunState;
  onPick: (p: { lat: number; lon: number }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(300);
  const [z, setZ] = useState(17);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 300));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const h = MAP_H;
  const [cx, cy] = lonLatToPx(sun.lon, sun.lat, z);
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const n = 2 ** z;
  const tiles: { key: string; src: string; left: number; top: number }[] = [];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + w) / 256); tx++) {
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + h) / 256); ty++) {
      if (ty < 0 || ty >= n) continue;
      const x = ((tx % n) + n) % n;
      tiles.push({
        key: `${z}/${tx}/${ty}`,
        src: `https://tile.openstreetmap.org/${z}/${x}/${ty}.png`,
        left: tx * 256 - x0,
        top: ty * 256 - y0,
      });
    }
  }

  const r = Math.min(w, h) / 2 - 12;
  const year = sun.day.slice(0, 4);
  const site = { utc: sun.utc, lat: sun.lat, lon: sun.lon };
  const { today, june, dec } = useMemo(() => {
    const line = (pts: [number, number][]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    return {
      today: line(sunPathPlan({ ...site, day: sun.day }, r)),
      june: line(sunPathPlan({ ...site, day: `${year}-06-21` }, r)),
      dec: line(sunPathPlan({ ...site, day: `${year}-12-21` }, r)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sun.day, sun.utc, sun.lat, sun.lon, r, year]);

  const times = sunTimes(sun);
  const ray = (az: number, len = r) => [len * Math.sin(az * RAD), -len * Math.cos(az * RAD)];
  const rise = times && ray(sunPosition({ ...sun, minutes: times.rise }).azimuth);
  const set = times && ray(sunPosition({ ...sun, minutes: times.set }).azimuth);
  const pos = sunPosition(sun);
  const now = pos.altitude > 0 ? ray(pos.azimuth, ((90 - pos.altitude) / 90) * r) : null;
  const front = ray(sun.front, r * 0.55);

  const pick = (e: React.MouseEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    onPick(pxToLonLat(x0 + e.clientX - b.left, y0 + e.clientY - b.top, z));
  };

  return (
    <div className="ifc-sun-map">
      <div
        ref={box}
        className="ifc-sun-map-box"
        style={{ height: h }}
        onClick={pick}
        title="Click to move the site here"
      >
        {tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={t.key}
            src={t.src}
            alt=""
            crossOrigin="anonymous"
            draggable={false}
            style={{ left: t.left, top: t.top }}
          />
        ))}
        <svg width={w} height={h} viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`}>
          <circle r={r} className="ring" />
          <circle r={r / 2} className="ring faint" />
          {june && <polyline points={june} className="path june" />}
          {dec && <polyline points={dec} className="path dec" />}
          {today && <polyline points={today} className="path today" />}
          {rise && <line x2={rise[0]} y2={rise[1]} className="rise" />}
          {set && <line x2={set[0]} y2={set[1]} className="set" />}
          <line x2={front[0]} y2={front[1]} className="front" markerEnd="url(#ifc-front-arrow)" />
          {now && (
            <>
              <line x2={now[0]} y2={now[1]} className="now" />
              <circle cx={now[0]} cy={now[1]} r={6} className="sun" />
            </>
          )}
          <circle r={4} className="site" />
          <text x={0} y={-h / 2 + 13} className="north">
            N
          </text>
          <defs>
            <marker id="ifc-front-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill="#818cf8" />
            </marker>
          </defs>
        </svg>
        <div className="ifc-sun-map-zoom" onClick={(e) => e.stopPropagation()}>
          <button className="ifc-act" aria-label="Zoom in" onClick={() => setZ((v) => Math.min(19, v + 1))}>
            +
          </button>
          <button className="ifc-act" aria-label="Zoom out" onClick={() => setZ((v) => Math.max(3, v - 1))}>
            −
          </button>
        </div>
        <a
          className="ifc-sun-map-attr"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          © OpenStreetMap contributors
        </a>
      </div>
      <div className="ifc-sun-legend">
        <span className="today">This day</span>
        <span className="june">21 Jun</span>
        <span className="dec">21 Dec</span>
        <span className="rise">Sunrise</span>
        <span className="set">Sunset</span>
        <span className="front">Front</span>
      </div>
    </div>
  );
}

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
  const [siteOpen, setSiteOpen] = useState(false);
  const pos = sunPosition(sun);
  const times = sunTimes(sun);
  const lo = times ? Math.floor(times.rise) : 0;
  const hi = times ? Math.ceil(times.set) : 1439;
  const year = sun.day.slice(0, 4);
  const badPlace = place !== null && !parsePlace(place);
  const approx = source.place === "default" || source.north === "default";
  const where = usePlaceName(sun.lat, sun.lon);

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
  const month = (step: number) => onChange({ day: addMonths(sun.day, step), on: true });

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

      <div className="ifc-sun-month">
        <button className="ifc-act" aria-label="Previous month" title="Previous month" onClick={() => month(-1)}>
          ‹
        </button>
        <span className="ifc-sun-month-label">{monthLabel(sun.day)}</span>
        <button className="ifc-act" aria-label="Next month" title="Next month" onClick={() => month(1)}>
          ›
        </button>
        <button
          className={`ifc-act ifc-sun-months ${sun.months ? "on" : ""}`}
          role="switch"
          aria-checked={sun.months}
          title="While playing, move to the next month after each sunset"
          onClick={() => onChange({ months: !sun.months })}
        >
          ⟳ Month by month
        </button>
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

      <div className="ifc-sun-heat">
        <span className="ifc-sun-heat-title">Solar heat map</span>
        <div className="ifc-sec-tabs" role="radiogroup" aria-label="Solar heat map">
          {(
            [
              ["off", "Off"],
              ["now", "Now"],
              ["day", "Whole day"],
            ] as [HeatMode, string][]
          ).map(([m, label]) => (
            <button
              key={m}
              role="radio"
              aria-checked={sun.heat === m}
              className={`ifc-act ${sun.heat === m ? "on" : ""}`}
              onClick={() => onChange({ heat: m, ...(m !== "off" ? { on: true } : {}) })}
            >
              {label}
            </button>
          ))}
        </div>
        {sun.heat !== "off" && (
          <>
            <div className="ifc-sun-heat-bar" style={{ background: HEAT_GRADIENT }} />
            <div className="ifc-sun-heat-scale">
              <span>{sun.heat === "now" ? "Shade" : "0"}</span>
              <span>
                {HEAT_SCALE[sun.heat].label}, {HEAT_SCALE[sun.heat].unit}
              </span>
              <span>{sun.heat === "now" ? "Full sun ≈1000" : `${HEAT_SCALE[sun.heat].max}+`}</span>
            </div>
            <small className="ifc-meta">
              {sun.heat === "now"
                ? "Every surface, with cast shadows, from the sun at the chosen time (clear sky). Play the day to watch it move; Intensity adjusts the scale."
                : "Clear sky, summed over the day. One value per element (its sunniest face); shade from other parts of the building is not counted."}
            </small>
          </>
        )}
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

      <details
        className="ifc-sun-site"
        onToggle={(e) => setSiteOpen((e.currentTarget as HTMLDetailsElement).open)}
      >
        <summary>
          Location and north
          {where.place && <span className="ifc-sun-where"> · {where.place.name}</span>}
          {approx && <small> · not in this IFC, please check</small>}
          {source.place === "saved" && <small> · set by hand in this browser</small>}
        </summary>
        <div className="ifc-sun-source">
          {source.place === "saved"
            ? "Location typed in here overrides the IFC (saved in this browser). Reset to use the IFC again."
            : source.place === "ifc"
              ? "Location from the IFC (map georeferencing when present, else IfcSite)."
              : "No location in this IFC: showing a default. Paste the site coordinates below."}
        </div>

        <div className="ifc-sun-place" title={where.place?.full}>
          {where.busy && !where.place ? (
            <span className="ifc-meta">Finding place…</span>
          ) : where.place ? (
            <>
              <b>{where.place.name}</b>
              {where.place.area && <span>{where.place.area}</span>}
            </>
          ) : (
            <span className="ifc-meta">
              {where.failed ? "Place name unavailable (offline?)" : "No named place here"}
            </span>
          )}
          <span className="ifc-sun-links">
            <a
              href={`https://www.openstreetmap.org/?mlat=${sun.lat}&mlon=${sun.lon}#map=17/${sun.lat}/${sun.lon}`}
              target="_blank"
              rel="noreferrer"
            >
              OSM ↗
            </a>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${sun.lat},${sun.lon}`}
              target="_blank"
              rel="noreferrer"
            >
              Google Maps ↗
            </a>
            <a
              href={`https://www.google.com/maps/@?api=1&map_action=map&center=${sun.lat},${sun.lon}&zoom=19&basemap=satellite`}
              target="_blank"
              rel="noreferrer"
            >
              Satellite ↗
            </a>
          </span>
        </div>

        {siteOpen && <SiteMap sun={sun} onPick={(p) => onSite(p)} />}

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
