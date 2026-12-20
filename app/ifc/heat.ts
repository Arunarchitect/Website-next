// Solar heat map, two modes:
// - "now": per pixel, WITH cast shadows. The model is painted plain white and lit only by the
//   sun (strength = clear-sky sunlight for this sun height) plus a little sky light, so the
//   renderer's own shading + shadow map gives the sunlight on every pixel. A CSS/SVG filter on
//   the canvas then maps that brightness to thermal colours.
// - "day": one value per element (the renderer can only colour whole IFC entities). Each element
//   is split into its main faces by direction; its sunniest face (>= 10% of its biggest face)
//   sets the colour. Clear sky, summed over the day; shade from other parts is NOT counted.
import type { Renderer, RenderOptions } from "@ifc-lite/renderer";
import { sunDirection, sunPosition } from "./sun";
import type { HeatMode, SunState } from "./sun";

const RAD = Math.PI / 180;
const DAY_STEP = 15; // minutes between samples for the whole-day total
const MIN_SHARE = 0.1; // a face must be this share of the element's biggest face to count
const NOW_GAIN = 1.15; // sun strength in "now" mode at 1000 W/m² (times the Intensity slider)
const NOW_SKY = 0.07; // sky light in "now" mode, so shade is not pure black
const WHITE = 0.92; // plain surface colour in "now" mode
const FILTER_ID = "ifc-thermal";

export const HEAT_SCALE: Record<Exclude<HeatMode, "off">, { max: number; unit: string; label: string }> = {
  now: { max: 1000, unit: "W/m²", label: "Sunlight now, with shadows (approx.)" },
  day: { max: 8, unit: "kWh/m²", label: "Sunlight over the day" },
};

// Thermal-camera style ("ironbow"): deep blue/purple → red → orange → yellow → white.
const STOPS: [number, [number, number, number]][] = [
  [0, [0.04, 0.03, 0.22]],
  [0.2, [0.32, 0.05, 0.55]],
  [0.42, [0.78, 0.1, 0.38]],
  [0.6, [0.96, 0.3, 0.08]],
  [0.78, [1, 0.62, 0.05]],
  [0.92, [1, 0.9, 0.3]],
  [1, [1, 1, 0.88]],
];
export function heatColor(t: number): [number, number, number] {
  const v = Math.min(1, Math.max(0, t));
  for (let i = 1; i < STOPS.length; i++) {
    const [b, cb] = STOPS[i];
    if (v <= b) {
      const [a, ca] = STOPS[i - 1];
      const k = (v - a) / (b - a);
      return [0, 1, 2].map((j) => ca[j] + (cb[j] - ca[j]) * k) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}
export const HEAT_GRADIENT = `linear-gradient(90deg, ${STOPS.map(
  ([t, c]) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")}) ${t * 100}%`,
).join(", ")})`;

// SVG filter: brightness → thermal colours (works on any canvas, including WebGPU).
function ensureFilter() {
  if (typeof document === "undefined" || document.getElementById(FILTER_ID)) return;
  const n = 24;
  const ch = [0, 1, 2].map((j) =>
    Array.from({ length: n + 1 }, (_, i) => heatColor(i / n)[j].toFixed(3)).join(" "),
  );
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  svg.innerHTML = `<filter id="${FILTER_ID}" color-interpolation-filters="sRGB">
    <feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0"/>
    <feComponentTransfer>
      <feFuncR type="table" tableValues="${ch[0]}"/>
      <feFuncG type="table" tableValues="${ch[1]}"/>
      <feFuncB type="table" tableValues="${ch[2]}"/>
    </feComponentTransfer>
  </filter>`;
  document.body.appendChild(svg);
}

// Clear-sky direct sunlight (W/m² facing the sun) for a sun altitude: Kasten–Young air mass, Meinel.
function directNormal(altDeg: number) {
  if (altDeg <= 0) return 0;
  const am = 1 / (Math.sin(altDeg * RAD) + 0.50572 * Math.pow(altDeg + 6.07995, -1.6364));
  return 1353 * Math.pow(0.7, Math.pow(am, 0.678));
}
// W/m² on a face with outward normal (nx, ny, nz), +Y up, for sun direction s.
function onFace(nx: number, ny: number, nz: number, s: readonly number[], dni: number) {
  const direct = dni * Math.max(0, nx * s[0] + ny * s[1] + nz * s[2]);
  const diffuse = 0.1 * dni * (1 + ny) * 0.5; // sky light, more on faces that look up
  return direct + diffuse;
}

type Piece = {
  expressId: number;
  positions: Float32Array;
  indices: Uint32Array;
  origin?: ArrayLike<number>;
  color?: ArrayLike<number>;
};
type SceneColor = {
  iterateMeshData: () => Iterable<Piece>;
  // Device and pipeline typed loosely: the project has no WebGPU type definitions.
  setColorOverrides?: (m: Map<number, [number, number, number, number]>, d: unknown, p: unknown) => void;
  clearColorOverrides?: () => void;
};
// Main faces of every element, flattened: normals[3*i..], one element owns faces start[e]..start[e+1].
type Faces = { ids: number[]; alpha: number[]; start: Uint32Array; normals: Float32Array };

function buildFaces(scene: SceneColor): Faces {
  const byId = new Map<number, Piece[]>();
  for (const m of scene.iterateMeshData()) {
    if (!m.positions || !m.indices) continue;
    const list = byId.get(m.expressId);
    if (list) list.push(m);
    else byId.set(m.expressId, [m]);
  }
  const ids: number[] = [];
  const alpha: number[] = []; // keep glass see-through
  const start: number[] = [0];
  const normals: number[] = [];
  const tri = (p: Piece, i: number) => {
    const o = p.origin ?? [0, 0, 0];
    const a = p.indices[i] * 3, b = p.indices[i + 1] * 3, c = p.indices[i + 2] * 3;
    const P = p.positions;
    const ax = P[a] + o[0], ay = P[a + 1] + o[1], az = P[a + 2] + o[2];
    const ux = P[b] + o[0] - ax, uy = P[b + 1] + o[1] - ay, uz = P[b + 2] + o[2] - az;
    const vx = P[c] + o[0] - ax, vy = P[c + 1] + o[1] - ay, vz = P[c + 2] + o[2] - az;
    // Cross product: length = 2 × area. Centre of the triangle for the outward test.
    return {
      nx: uy * vz - uz * vy,
      ny: uz * vx - ux * vz,
      nz: ux * vy - uy * vx,
      cx: ax + (ux + vx) / 3,
      cy: ay + (uy + vy) / 3,
      cz: az + (uz + vz) / 3,
    };
  };

  for (const [id, pieces] of byId) {
    // 1. Centre of the element (area-weighted), to tell outside from inside.
    let sx = 0, sy = 0, sz = 0, sa = 0;
    for (const p of pieces)
      for (let i = 0; i + 2 < p.indices.length; i += 3) {
        const t = tri(p, i);
        const a = Math.hypot(t.nx, t.ny, t.nz);
        sx += t.cx * a; sy += t.cy * a; sz += t.cz * a; sa += a;
      }
    if (sa <= 0) continue;
    const gx = sx / sa, gy = sy / sa, gz = sz / sa;

    // 2. Group triangles by outward direction (≈ 15° bins).
    const bins = new Map<string, number[]>(); // [sum nx, ny, nz (area-weighted), area]
    for (const p of pieces)
      for (let i = 0; i + 2 < p.indices.length; i += 3) {
        const t = tri(p, i);
        const len = Math.hypot(t.nx, t.ny, t.nz);
        if (len <= 1e-12) continue;
        let nx = t.nx / len, ny = t.ny / len, nz = t.nz / len;
        if (nx * (t.cx - gx) + ny * (t.cy - gy) + nz * (t.cz - gz) < 0) {
          nx = -nx; ny = -ny; nz = -nz;
        }
        const k = `${Math.round(nx * 4)},${Math.round(ny * 4)},${Math.round(nz * 4)}`;
        const area = len / 2;
        const bin = bins.get(k);
        if (bin) {
          bin[0] += nx * area; bin[1] += ny * area; bin[2] += nz * area; bin[3] += area;
        } else bins.set(k, [nx * area, ny * area, nz * area, area]);
      }
    let biggest = 0;
    bins.forEach((b) => (biggest = Math.max(biggest, b[3])));
    const before = normals.length;
    bins.forEach((b) => {
      if (b[3] < biggest * MIN_SHARE) return;
      const l = Math.hypot(b[0], b[1], b[2]) || 1;
      normals.push(b[0] / l, b[1] / l, b[2] / l);
    });
    if (normals.length === before) continue;
    ids.push(id);
    alpha.push(Math.min(...pieces.map((p) => (p.color ? Number(p.color[3]) : 1)).filter(Number.isFinite), 1));
    start.push(normals.length / 3);
  }
  return { ids, alpha, start: Uint32Array.from(start), normals: Float32Array.from(normals) };
}

export function createHeatmap(renderer: Renderer, canvas: HTMLCanvasElement) {
  let faces: Faces | null = null;
  let lastKey = "off";
  let mode: HeatMode = "off"; // what is on the model now

  const scene = () => renderer.getScene() as unknown as SceneColor;
  const setFilter = (on: boolean) => {
    if (on) ensureFilter();
    canvas.style.filter = on ? `url(#${FILTER_ID})` : "";
  };

  return {
    /** True while heat colours are on the model. */
    get on() {
      return mode !== "off";
    },
    /** Call every frame; only recomputes when something that matters changed. */
    update(s: SunState, allowed: boolean) {
      const want: HeatMode = allowed && s.on ? s.heat : "off";
      const key =
        want === "day" ? `day|${s.day}|${s.lat}|${s.lon}|${s.utc}|${s.front}` : want; // "now" colours never change
      if (key === lastKey) return;
      const sc = scene();
      if (want === "off") {
        if (mode !== "off") sc.clearColorOverrides?.();
        setFilter(false);
        mode = "off";
        lastKey = key;
        return;
      }
      const device = renderer.getGPUDevice();
      const pipeline = renderer.getPipeline();
      if (!device || !pipeline || !sc.setColorOverrides) return; // try again next frame
      faces ??= buildFaces(sc);
      const { ids, alpha, start, normals } = faces;
      const out = new Map<number, [number, number, number, number]>();

      if (want === "now") {
        for (let e = 0; e < ids.length; e++) out.set(ids[e], [WHITE, WHITE, WHITE, alpha[e]]);
      } else {
        // Sun every DAY_STEP minutes, weight in hours → kWh/m².
        const samples: { s: [number, number, number]; dni: number; w: number }[] = [];
        for (let m = DAY_STEP / 2; m < 1440; m += DAY_STEP) {
          const p = sunPosition({ ...s, minutes: m });
          const dni = directNormal(p.altitude);
          if (dni > 0) samples.push({ s: sunDirection(p, s.front), dni, w: DAY_STEP / 60 / 1000 });
        }
        const max = HEAT_SCALE.day.max;
        for (let e = 0; e < ids.length; e++) {
          let best = 0;
          for (let f = start[e]; f < start[e + 1]; f++) {
            const nx = normals[3 * f], ny = normals[3 * f + 1], nz = normals[3 * f + 2];
            let v = 0;
            for (const q of samples) v += onFace(nx, ny, nz, q.s, q.dni) * q.w;
            if (v > best) best = v;
          }
          const [r, g, b] = heatColor(best / max);
          out.set(ids[e], [r, g, b, alpha[e]]);
        }
      }
      sc.setColorOverrides(out, device, pipeline);
      setFilter(want === "now");
      mode = want;
      lastKey = key;
    },
    /** Render options for the current mode; spread after the normal sun lighting. */
    options(s: SunState): Partial<RenderOptions> {
      if (mode === "day") return { emphasizeOverrides: true };
      if (mode !== "now") return {};
      const p = sunPosition(s);
      const dni = directNormal(p.altitude);
      return {
        clearColor: [0, 0, 0, 1],
        environment: {
          sunDirection: sunDirection(p, s.front),
          sunColor: [1, 1, 1],
          sunIntensity: (NOW_GAIN * dni * s.strength) / 1000,
          skyColor: [1, 1, 1],
          groundColor: [0.4, 0.4, 0.4],
          ambientIntensity: NOW_SKY,
          fillIntensity: 0,
          rimIntensity: 0,
          sunSoftness: 0.02,
          exposure: 1,
          skyEnabled: false,
        },
        visualEnhancement: { enabled: false },
      };
    },
  };
}
