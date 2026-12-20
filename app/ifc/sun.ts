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
export type HeatMode = "off" | "now" | "day"; // solar heat-map colours, see heat.ts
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
  months: boolean; // while playing, step to the next month after each sunset
  heat: HeatMode;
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
  months: false,
  heat: "off",
  ...siteDefault(),
});

// ---------- Months ----------
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Same day of the month, n months later (31 Jan + 1 = 28/29 Feb).
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}
export const monthLabel = (day: string) => {
  const [y, m] = day.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};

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
// Map georeferencing (IfcMapConversion to a UTM IfcProjectedCRS): model metres → map → lat/lon.
export type Geo = {
  e0: number; // Eastings of the model origin
  n0: number; // Northings
  xa: number; // map direction of the model +X (XAxisAbscissa, XAxisOrdinate)
  xo: number;
  k: number; // map metres per model metre (Scale ÷ length unit)
  zone: number; // UTM zone
  south: boolean;
};

// UTM (WGS84) → latitude/longitude, Krüger series; well under a metre of error.
export function utmToLatLon(E: number, N: number, zone: number, south: boolean) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const x = E - 500000, y = south ? N - 10000000 : N;
  const mu = y / k0 / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p =
    mu +
    (1.5 * e1 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const s = Math.sin(p), c = Math.cos(p), t = Math.tan(p);
  const n1 = a / Math.sqrt(1 - e2 * s * s), t1 = t * t, c1 = ep2 * c * c;
  const r1 = (a * (1 - e2)) / Math.pow(1 - e2 * s * s, 1.5);
  const d = x / (n1 * k0);
  const lat =
    p -
    ((n1 * t) / r1) *
      ((d * d) / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6) / 720);
  const lon =
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d ** 5) / 120) /
    c;
  return { lat: lat / RAD, lon: (zone - 1) * 6 - 177 + lon / RAD };
}

// Latitude/longitude of a point in IFC model coordinates (metres, Z up).
export function mapToLatLon(g: Geo, x: number, y: number) {
  const E = g.e0 + g.k * (g.xa * x - g.xo * y);
  const N = g.n0 + g.k * (g.xo * x + g.xa * y);
  return utmToLatLon(E, N, g.zone, g.south);
}

// Distance in metres between two lat/lon points (for sanity checks).
export function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const dy = (a.lat - b.lat) * 111320;
  const dx = (a.lon - b.lon) * 111320 * Math.cos(((a.lat + b.lat) / 2) * RAD);
  return Math.hypot(dx, dy);
}

// UTM zone from the CRS: EPSG 326zz/327zz (WGS84), 258zz (ETRS89), 269zz (NAD83), or "UTM" + "43N".
function utmZone(name: string, projection: string, zoneText: string): { zone: number; south: boolean } | null {
  const epsg = /EPSG\s*:?\s*(\d{4,5})/i.exec(name)?.[1];
  if (epsg) {
    const n = Number(epsg);
    if (n >= 32601 && n <= 32660) return { zone: n - 32600, south: false };
    if (n >= 32701 && n <= 32760) return { zone: n - 32700, south: true };
    if (n >= 25828 && n <= 25838) return { zone: n - 25800, south: false };
    if (n >= 26901 && n <= 26923) return { zone: n - 26900, south: false };
  }
  if (/UTM/i.test(projection) || /UTM/i.test(name)) {
    const m = /(\d{1,2})\s*([NS])?/i.exec(zoneText) ?? /zone\s*(\d{1,2})\s*([NS])?/i.exec(name);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 60)
      return { zone: Number(m[1]), south: (m[2] ?? "N").toUpperCase() === "S" };
  }
  return null;
}

// IfcSite latitude and longitude, true north from the model context (or the map rotation),
// and the map georeferencing when there is one.
export function readSite(text: string): { lat?: number; lon?: number; front?: number; geo?: Geo } {
  const out: { lat?: number; lon?: number; front?: number; geo?: Geo } = {};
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
  const conv = [...args("IFCMAPCONVERSION"), ...args("IFCMAPCONVERSIONSCALED")][0];
  if (out.front === undefined && conv && conv[5] !== "$" && conv[6] !== "$")
    setNorth(Number(conv[6]), Number(conv[5]));

  // Map georeferencing → Geo (UTM only; other projections fall back to the IfcSite lat/lon).
  if (conv) {
    const crsId = /^#(\d+)$/.exec(conv[1] ?? "")?.[1];
    const crs = crsId && new RegExp(`#${crsId}\\s*=\\s*IFCPROJECTEDCRS\\s*\\(([\\s\\S]*?)\\)\\s*;`, "i").exec(text);
    const c = crs ? splitArgs(crs[1]) : [];
    const str = (v?: string) => (v ?? "").replace(/^'|'$/g, "");
    const z = crs ? utmZone(str(c[0]), str(c[4]), str(c[5])) : null;
    const num = (v: string | undefined, d: number) => {
      const n = Number(v);
      return v && v !== "$" && Number.isFinite(n) ? n : d;
    };
    const e0 = num(conv[2], NaN);
    const n0 = num(conv[3], NaN);
    if (z && Number.isFinite(e0) && Number.isFinite(n0)) {
      let xa = num(conv[5], 1);
      let xo = num(conv[6], 0);
      const l = Math.hypot(xa, xo) || 1;
      xa /= l;
      xo /= l;
      out.geo = { e0, n0, xa, xo, k: num(conv[7], 1) / lengthUnit(text), ...z };
    }
  }
  return out;
}

// Metres per project length unit (model coordinates in the IFC are in this unit).
function lengthUnit(text: string): number {
  // The project's own unit assignment first: a file can hold other length units for other uses.
  const proj = /=\s*IFCPROJECT\s*\(([\s\S]*?)\)\s*;/i.exec(text);
  const ua = proj && /^#(\d+)$/.exec(splitArgs(proj[1])[8] ?? "")?.[1];
  const list = ua && new RegExp(`#${ua}\\s*=\\s*IFCUNITASSIGNMENT\\s*\\(\\s*\\(([^)]*)\\)`, "i").exec(text);
  for (const ref of list ? list[1].split(",") : []) {
    const id = ref.trim().replace("#", "");
    const line = new RegExp(`#${id}\\s*=\\s*(IFCSIUNIT|IFCCONVERSIONBASEDUNIT)\\s*\\(([^;]*)\\)\\s*;`, "i").exec(text);
    if (!line || !/\.LENGTHUNIT\./i.test(line[2])) continue;
    if (line[1].toUpperCase() === "IFCCONVERSIONBASEDUNIT")
      return /'(INCH|IN)'/i.test(line[2]) ? 0.0254 : /'(FOOT|FEET|FT)'/i.test(line[2]) ? 0.3048 : 1;
    const pre = /\.(MILLI|CENTI|DECI|KILO)\./i.exec(line[2])?.[1].toUpperCase();
    return pre ? { MILLI: 0.001, CENTI: 0.01, DECI: 0.1, KILO: 1000 }[pre]! : 1;
  }
  const si = /IFCSIUNIT\s*\(\s*\*\s*,\s*\.LENGTHUNIT\.\s*,\s*(\$|\.\w+\.)\s*,\s*\.METRE\.\s*\)/i.exec(text);
  if (si) {
    const pre: Record<string, number> = { ".MILLI.": 0.001, ".CENTI.": 0.01, ".DECI.": 0.1, ".KILO.": 1000 };
    return pre[si[1].toUpperCase()] ?? 1;
  }
  if (/IFCCONVERSIONBASEDUNIT\s*\([^;]*\.LENGTHUNIT\.\s*,\s*'(FOOT|FEET|FT)'/i.test(text)) return 0.3048;
  if (/IFCCONVERSIONBASEDUNIT\s*\([^;]*\.LENGTHUNIT\.\s*,\s*'(INCH|IN)'/i.test(text)) return 0.0254;
  return 1;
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

// ---------- Place name (OpenStreetMap Nominatim) ----------
// Free, no key; their policy is max 1 request a second, so callers debounce and we cache.
export type PlaceName = { name: string; area: string; full: string };
const placeCache = new Map<string, PlaceName | null>();
export async function placeName(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<PlaceName | null> {
  const k = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (placeCache.has(k)) return placeCache.get(k)!;
  const url =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1` +
    `&accept-language=en&lat=${lat}&lon=${lon}`;
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const j = (await res.json()) as {
    error?: string;
    name?: string;
    display_name?: string;
    address?: Record<string, string>;
  };
  if (j.error || !j.address) {
    placeCache.set(k, null);
    return null;
  }
  const a = j.address;
  const name =
    a.suburb || a.village || a.town || a.city || a.hamlet || a.municipality || a.county || j.name || "";
  const area = [a.city !== name ? a.city : "", a.state_district, a.state, a.country]
    .filter((v, i, all) => v && v !== name && all.indexOf(v) === i)
    .join(", ");
  const out = { name: name || area, area: name ? area : "", full: j.display_name ?? "" };
  placeCache.set(k, out);
  return out;
}

// ---------- OSM map tiles (Web Mercator) ----------
// World pixel position at zoom z, 256 px tiles.
export function lonLatToPx(lon: number, lat: number, z: number): [number, number] {
  const n = 256 * 2 ** z;
  const s = Math.sin(clamp(lat, -85.05, 85.05) * RAD);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}
export function pxToLonLat(x: number, y: number, z: number): { lat: number; lon: number } {
  const n = 256 * 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / RAD;
  return { lat, lon: wrap(lon + 180) - 180 };
}

// Sun path over one day as plan points: azimuth around, altitude inward (horizon = r, zenith = 0).
export function sunPathPlan(
  s: Pick<SunState, "day" | "utc" | "lat" | "lon">,
  r: number,
): [number, number][] {
  const pts: [number, number][] = [];
  for (let m = 0; m <= 1440; m += 10) {
    const p = sunPosition({ ...s, minutes: m });
    if (p.altitude < 0) continue;
    const d = ((90 - p.altitude) / 90) * r;
    pts.push([d * Math.sin(p.azimuth * RAD), -d * Math.cos(p.azimuth * RAD)]);
  }
  return pts;
}

// "9.9312, 76.2673", as copied from Google Maps.
export function parsePlace(text: string): { lat: number; lon: number } | null {
  const m = /^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/.exec(text);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
