// Sun study: where the sun is for a place, date and time, and how that lights the model.
// Scene axes: +X right, +Y up, -Z is the model's +Y ("back"), +Z is the "Front" view side.
import type { RenderOptions } from "@ifc-lite/renderer";
import { clamp, mix, splitArgs } from "./ifc-utils";

const RAD = Math.PI / 180;

// ---------- Settings ----------
export const DEFAULT_PLACE = { lat: 9.9312, lon: 76.2673 }; // Kochi, used when the IFC has no location
const SHADOW_SIZE = 4096; // shadow map pixels on desktop (clamped to what the GPU allows)
const SHADOW_SIZE_PHONE = 1024;
const SUN_ANGLE = 0.6; // apparent size of the sun in degrees: larger = softer shadow edges
export const PLAY_STEP = 4; // minutes per tick while playing
export const PLAY_TICK = 60; // milliseconds between ticks

// ---------- State ----------
export type SunState = {
  on: boolean;
  day: string; // YYYY-MM-DD
  minutes: number; // local clock time at the site, 0..1439
  utc: number; // site clock offset from UTC in hours (India = 5.5)
  lat: number;
  lon: number;
  front: number; // compass bearing the "Front" view side faces: 0 N, 90 E, 180 S, 270 W
  strength: number; // direct sunlight, 1 = normal
  sky: boolean; // sky background and corner shading
  playing: boolean;
};

// Only these belong to the site; the rest is the current study.
export type SunSite = Pick<SunState, "lat" | "lon" | "front" | "utc">;
export type SunSource = { place: "ifc" | "saved" | "default"; north: "ifc" | "saved" | "default" };
export const SOURCE_DEFAULT: SunSource = { place: "default", north: "default" };

const pad = (n: number) => String(n).padStart(2, "0");
export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const clock = (min: number) => `${pad(Math.floor(min / 60))}:${pad(Math.floor(min % 60))}`;
export const compass = (deg: number) =>
  ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
const wrap = (deg: number) => ((deg % 360) + 360) % 360;

export const siteDefault = (): SunSite => ({
  ...DEFAULT_PLACE,
  front: 180, // the model's +Y is north
  utc: -new Date().getTimezoneOffset() / 60,
});
export const sunDefault = (): SunState => ({
  on: false,
  day: dayOf(new Date()),
  minutes: 600,
  strength: 1,
  sky: true,
  playing: false,
  ...siteDefault(),
});

// ---------- Sun position ----------
export type SunPos = { altitude: number; azimuth: number }; // degrees; azimuth clockwise from true north

// Low-precision almanac formula, good to a few hundredths of a degree.
export function sunPosition(s: Pick<SunState, "day" | "minutes" | "utc" | "lat" | "lon">): SunPos {
  const [y, m, d] = s.day.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + (s.minutes - s.utc * 60) * 60000;
  const n = ms / 86400000 - 10957.5; // days since 1 Jan 2000, 12:00 UTC
  const g = (357.529 + 0.98560028 * n) * RAD;
  const q = 280.459 + 0.98564736 * n;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = (23.439 - 0.00000036 * n) * RAD;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(tilt) * Math.sin(L));
  const sidereal = (280.46061837 + 360.98564736629 * n + s.lon) * RAD;
  const ha = sidereal - ra;
  const lat = s.lat * RAD;
  const alt = Math.asin(
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha),
  );
  const az = Math.atan2(
    -Math.cos(dec) * Math.sin(ha),
    Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(ha) * Math.sin(lat),
  );
  return { altitude: alt / RAD, azimuth: wrap(az / RAD) };
}

// Sunrise and sunset in minutes of the local day, or null where the sun doesn't rise or set.
export function sunTimes(
  s: Pick<SunState, "day" | "utc" | "lat" | "lon">,
): { rise: number; set: number } | null {
  const up = (minutes: number) => sunPosition({ ...s, minutes }).altitude + 0.833;
  let rise: number | null = null;
  let set: number | null = null;
  for (let a = 0; a < 1440; a += 20) {
    const fa = up(a);
    const fb = up(a + 20);
    if (fa < 0 === fb < 0) continue;
    const at = a + (20 * fa) / (fa - fb);
    if (fa < 0) rise = at;
    else set = at;
  }
  // A wrong clock offset can put night in the middle of the day; treat that as unknown.
  return rise !== null && set !== null && rise < set ? { rise, set } : null;
}

// Unit vector from the model towards the sun.
export function sunDirection(p: SunPos, front: number): [number, number, number] {
  const alt = p.altitude * RAD;
  // Angle clockwise from the model's +Y, seen from above.
  const a = (p.azimuth + 180 - front) * RAD;
  return [Math.cos(alt) * Math.sin(a), Math.sin(alt), -Math.cos(alt) * Math.cos(a)];
}

// ---------- Lighting ----------
const ramp = (v: number, a: number, b: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix3 = (a: readonly number[], b: readonly number[], t: number) =>
  [0, 1, 2].map((i) => mix(a[i], b[i], t)) as [number, number, number];

export function sunLighting(s: SunState, phone: boolean): Partial<RenderOptions> {
  if (!s.on) return {};
  const pos = sunPosition(s);
  const up = ramp(pos.altitude, -1, 8); // strength of direct sun
  const light = ramp(pos.altitude, -10, 12); // daylight left in the sky
  const high = ramp(pos.altitude, 2, 35); // warm near the horizon, neutral when high
  return {
    environment: {
      sunDirection: sunDirection(pos, s.front),
      sunColor: mix3([1, 0.56, 0.3], [1, 0.95, 0.87], high),
      sunIntensity: 0.62 * up * s.strength,
      skyColor: mix3([0.16, 0.2, 0.32], [0.31, 0.35, 0.41], light),
      groundColor: mix3([0.08, 0.08, 0.1], [0.25, 0.22, 0.19], light),
      ambientIntensity: mix(0.3, 0.6, light),
      fillIntensity: 0.06 * light,
      rimIntensity: 0,
      sunSoftness: 0.05,
      exposure: 0.85,
      skyEnabled: s.sky,
    },
    sunShadows: {
      enabled: pos.altitude > 0.5,
      resolution: phone ? SHADOW_SIZE_PHONE : SHADOW_SIZE,
      sunAngleDeg: SUN_ANGLE,
    },
    ...(s.sky
      ? {
          visualEnhancement: {
            enabled: true,
            contactShading: { quality: phone ? "low" : "high", intensity: 0.7, radius: 0.8 },
          } as const,
        }
      : {}),
  };
}

// ---------- Site data in the IFC ----------
// IfcSite latitude and longitude, and true north from the model context (or the map rotation).
export function readSite(text: string): { lat?: number; lon?: number; front?: number } {
  const out: { lat?: number; lon?: number; front?: number } = {};
  const args = (type: string) =>
    [...text.matchAll(new RegExp(`=\\s*${type}\\s*\\(([\\s\\S]*?)\\)\\s*;`, "gi"))].map((m) =>
      splitArgs(m[1]),
    );
  const nums = (a?: string) => (a ?? "").replace(/[()]/g, "").split(",").map(Number);
  const angle = (a?: string) => {
    if (!a || !a.startsWith("(")) return undefined;
    const [d = 0, m = 0, s = 0, u = 0] = nums(a);
    const v = d + m / 60 + (s + u / 1e6) / 3600;
    return Number.isFinite(v) ? v : undefined;
  };

  for (const a of args("IFCSITE")) {
    const lat = angle(a[9]);
    const lon = angle(a[10]);
    if (lat === undefined || lon === undefined || (lat === 0 && lon === 0)) continue;
    out.lat = lat;
    out.lon = lon;
    break;
  }

  // North as a vector in the model's plan; its clockwise angle from +Y gives the front bearing.
  const setNorth = (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x, y) > 1e-6)
      out.front = wrap(180 - Math.atan2(x, y) / RAD);
  };
  for (const a of args("IFCGEOMETRICREPRESENTATIONCONTEXT")) {
    const id = /^#(\d+)$/.exec(a[5] ?? "")?.[1];
    const dir = id && new RegExp(`#${id}\\s*=\\s*IFCDIRECTION\\s*\\(([\\s\\S]*?)\\)\\s*;`, "i").exec(text);
    if (!dir) continue;
    const [x, y] = nums(dir[1]);
    setNorth(x, y);
    break;
  }
  if (out.front === undefined) {
    const a = [...args("IFCMAPCONVERSION"), ...args("IFCMAPCONVERSIONSCALED")][0];
    if (a && a[5] !== "$" && a[6] !== "$") setNorth(Number(a[6]), Number(a[5]));
  }
  return out;
}

// ---------- Remembered per file, in this browser ----------
const key = (file: string) => `ifc-sun:${file}`;
export function loadSite(file: string): Partial<SunSite> {
  try {
    const v = JSON.parse(localStorage.getItem(key(file)) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(
      ["lat", "lon", "front", "utc"].filter((k) => Number.isFinite(v[k])).map((k) => [k, v[k]]),
    );
  } catch {
    return {};
  }
}
export function saveSite(file: string, site: Partial<SunSite> | null) {
  try {
    if (site) localStorage.setItem(key(file), JSON.stringify({ ...loadSite(file), ...site }));
    else localStorage.removeItem(key(file));
  } catch {
    /* private mode: just not remembered */
  }
}

// "9.9312, 76.2673", as copied from Google Maps.
export function parsePlace(text: string): { lat: number; lon: number } | null {
  const m = /^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/.exec(text);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
