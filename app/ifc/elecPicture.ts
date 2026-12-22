// Colour pictures for the electrician's sheets, drawn on the CPU straight from the meshes, whatever
// the 3D view shows: flat ones to scale (drawPicture) and views into the room (drawView).
import type { P2, Piece } from "./elevations";

export type Picture = { data: Uint8ClampedArray; width: number; height: number };
// Where a model point (plan x, plan y, height; metres) lands: right and up in the picture, and how
// far behind the viewer's side of it. Smaller depth is nearer.
export type Projection = (x: number, y: number, z: number) => [number, number, number];
type Item = { id: number; pieces: Iterable<Piece> };

const SMOOTH = 2; // drawn this much larger, then averaged
const LIMIT = 9e6; // pixels before averaging
const BACK = [234, 241, 248]; // seen through glass and openings
const GHOST = 0.22; // how solid the things in front of a point are drawn
const GHOST_LINE = 0.55; // ...and their outlines
const STEP = 0.025; // metres; a jump in depth this big gets a line

export function drawPicture(items: Item[], project: Projection, wide: number, high: number, perMetre: number, inside?: (x: number, y: number) => boolean, faded?: Set<number>): Picture {
  return draw(items, project, null, wide, high, perMetre, inside, faded);
}

// Standing at `eye`, looking along `forward`. The picture covers x0..x1 and y0..y1, measured in metres
// on a plane `distance` in front of the eye; nothing nearer than `near` is drawn.
export type V3N = [number, number, number];
export type Camera = { eye: V3N; right: V3N; up: V3N; forward: V3N; distance: number; near: number; x0: number; x1: number; y0: number; y1: number };
export const drawView = (items: Item[], c: Camera, perMetre: number, faded?: Set<number>): Picture => draw(items, null, c, c.x1 - c.x0, c.y1 - c.y0, perMetre, undefined, faded);

// Which things stand between two places? Pairs of points in the model (plan x, plan y, height).
// The last few centimetres do not count: that is the finish the switch is set in.
const FINISH = 0.04;
export function between(items: Item[], sight: [V3N, V3N][]): Set<number> {
  const found = new Set<number>();
  const rays = sight.map(([a, b]) => {
    const d: V3N = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1;
    return { a, d: [d[0] / l, d[1] / l, d[2] / l] as V3N, l: l - FINISH };
  });
  for (const { id, pieces } of items)
    search: for (const q of pieces) {
      const o = q.origin ?? [0, 0, 0];
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      const at = (i: number): V3N => [q.positions[i * 3] + o[0], -(q.positions[i * 3 + 2] + o[2]), q.positions[i * 3 + 1] + o[1]];
      for (let i = 0; i < q.positions.length / 3; i++) {
        const p = at(i);
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], p[k]);
          hi[k] = Math.max(hi[k], p[k]);
        }
      }
      for (const { a, d, l } of rays) {
        let t0 = 0;
        let t1 = l;
        for (let k = 0; k < 3; k++) {
          if (Math.abs(d[k]) < 1e-9) {
            if (a[k] < lo[k] || a[k] > hi[k]) t1 = -1;
            continue;
          }
          const [u, v] = [(lo[k] - a[k]) / d[k], (hi[k] - a[k]) / d[k]];
          t0 = Math.max(t0, Math.min(u, v));
          t1 = Math.min(t1, Math.max(u, v));
        }
        if (t0 > t1 + 1e-6) continue;
        const n = q.indices?.length ?? q.positions.length / 3;
        for (let i = 0; i + 2 < n; i += 3) {
          const [A, B, C] = [0, 1, 2].map((k) => at(q.indices ? q.indices[i + k] : i + k));
          const e: V3N = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
          const f: V3N = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
          const h: V3N = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]];
          const det = along(e, ...h);
          if (Math.abs(det) < 1e-12) continue;
          const s: V3N = [a[0] - A[0], a[1] - A[1], a[2] - A[2]];
          const u = along(s, ...h) / det;
          if (u < 0 || u > 1) continue;
          const g: V3N = [s[1] * e[2] - s[2] * e[1], s[2] * e[0] - s[0] * e[2], s[0] * e[1] - s[1] * e[0]];
          const v = along(d, ...g) / det;
          if (v < 0 || u + v > 1) continue;
          const t = along(f, ...g) / det;
          if (t > 0 && t < l) {
            found.add(id);
            break search;
          }
        }
      }
    }
  return found;
}

const along = (a: V3N, x: number, y: number, z: number) => a[0] * x + a[1] * y + a[2] * z;
// Where a model point lands on that plane; null when it is behind the near limit.
export function seeAt(c: Camera, x: number, y: number, z: number): P2 | null {
  const [dx, dy, dz] = [x - c.eye[0], y - c.eye[1], z - c.eye[2]];
  const depth = along(c.forward, dx, dy, dz);
  if (depth < c.near) return null;
  const k = c.distance / depth;
  return [along(c.right, dx, dy, dz) * k - c.x0, along(c.up, dx, dy, dz) * k - c.y0];
}

function draw(items: Item[], project: Projection | null, camera: Camera | null, wide: number, high: number, perMetre: number, inside?: (x: number, y: number) => boolean, faded?: Set<number>): Picture {
  const scale = Math.min(perMetre * SMOOTH, Math.sqrt(LIMIT / Math.max(wide * high, 0.01)));
  const W = Math.max(2, Math.round((wide * scale) / SMOOTH)) * SMOOTH;
  const H = Math.max(2, Math.round((high * scale) / SMOOTH)) * SMOOTH;
  const kx = W / wide;
  const ky = H / high;
  const n = W * H;
  const layer = () => ({
    depth: new Float32Array(n).fill(Infinity),
    owner: new Int32Array(n),
    face: new Uint8Array(n), // which way the surface looks
    rgb: new Float32Array(n * 3),
  });
  const base = layer();
  let { depth, owner, face, rgb } = base; // what is being drawn on
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = BACK[c];

  // One triangle; `glass` blends over what is already behind it.
  const p = new Float64Array(9);
  // `light` and `look` are given for views; flat pictures take them from the slope.
  const fill = (id: number, color: ArrayLike<number>, glass: boolean, lit = 0, looks = 0) => {
    // Plain indexing and running sums: this is the inner loop of every picture.
    const ax = p[0], ay = p[1], az = p[2], bx = p[3], by = p[4], bz = p[5], cx = p[6], cy = p[7], cz = p[8];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5));
    const x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
    const y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    if (x0 > x1 || y0 > y1) return;
    // Slope of the surface in the picture gives its shade.
    const gx = ((bz - az) * (cy - ay) - (cz - az) * (by - ay)) / area;
    const gy = ((cz - az) * (bx - ax) - (bz - az) * (cx - ax)) / area;
    const sx = gx * kx;
    const sy = gy * ky;
    const len = Math.sqrt(sx * sx + sy * sy + 1);
    const light = lit || 0.62 + 0.38 / len + (0.1 * sy) / len - (0.05 * sx) / len;
    const look = looks || (1 + Math.round((sx / len + 1) * 7) * 16 + Math.round((sy / len + 1) * 7)) & 255;
    const alpha = glass ? Math.max(0.12, Math.min(0.6, color[3])) : 1;
    const keep = 1 - alpha;
    const red = Math.min(255, color[0] * 255 * light) * alpha;
    const green = Math.min(255, color[1] * 255 * light) * alpha;
    const blue = Math.min(255, color[2] * 255 * light) * alpha;
    // How the corner weights change from one pixel to the next.
    const ux = (by - cy) / area;
    const vx = (cy - ay) / area;
    for (let y = y0; y <= y1; y++) {
      const qx = x0 + 0.5;
      const qy = y + 0.5;
      const u = ((bx - qx) * (cy - qy) - (by - qy) * (cx - qx)) / area;
      const v = ((cx - qx) * (ay - qy) - (cy - qy) * (ax - qx)) / area;
      // First and last pixel of this row inside all three sides (weights u, v and 1 - u - v).
      let from = 0;
      let to = x1 - x0;
      const w = 1 - u - v;
      const wx = -ux - vx;
      if (ux > 0) from = Math.max(from, (-1e-7 - u) / ux);
      else if (ux < 0) to = Math.min(to, (-1e-7 - u) / ux);
      else if (u < -1e-7) continue;
      if (vx > 0) from = Math.max(from, (-1e-7 - v) / vx);
      else if (vx < 0) to = Math.min(to, (-1e-7 - v) / vx);
      else if (v < -1e-7) continue;
      if (wx > 0) from = Math.max(from, (-1e-7 - w) / wx);
      else if (wx < 0) to = Math.min(to, (-1e-7 - w) / wx);
      else if (w < -1e-7) continue;
      from = Math.ceil(from);
      to = Math.floor(to);
      let z = az + gx * (qx + from - ax) + gy * (qy - ay);
      for (let i = y * W + x0 + from, end = y * W + x0 + to; i <= end; i++, z += gx) {
        if (z >= depth[i]) continue;
        const o = i * 3;
        if (glass) {
          rgb[o] = rgb[o] * keep + red;
          rgb[o + 1] = rgb[o + 1] * keep + green;
          rgb[o + 2] = rgb[o + 2] * keep + blue;
        } else {
          depth[i] = z;
          owner[i] = id;
          face[i] = look;
          rgb[o] = red;
          rgb[o + 1] = green;
          rgb[o + 2] = blue;
        }
      }
    }
  };
  // A triangle in a view: shaded by the way it faces, cut at the near limit, then projected.
  const v = new Float64Array(9);
  const inView = (id: number, t: Float64Array, color: ArrayLike<number>, glass: boolean) => {
    const c = camera!;
    const ax = t[3] - t[0], ay = t[4] - t[1], az = t[5] - t[2], bx = t[6] - t[0], by = t[7] - t[1], bz = t[8] - t[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-12) return;
    if (nx * (c.eye[0] - t[0]) + ny * (c.eye[1] - t[1]) + nz * (c.eye[2] - t[2]) < 0) (nx = -nx), (ny = -ny), (nz = -nz);
    (nx /= l), (ny /= l), (nz /= l);
    // Floors brightest, ceilings a little darker, walls in two tones so corners show.
    const lit = nx * nx * (nx > 0 ? 0.88 : 0.82) + ny * ny * (ny > 0 ? 0.95 : 0.91) + nz * nz * (nz > 0 ? 1 : 0.9);
    const looks = 1 + ((Math.round((nx + 1) * 3) * 49 + Math.round((ny + 1) * 3) * 7 + Math.round((nz + 1) * 3)) % 251);
    for (let k = 0; k < 9; k += 3) {
      const dx = t[k] - c.eye[0], dy = t[k + 1] - c.eye[1], dz = t[k + 2] - c.eye[2];
      v[k] = along(c.right, dx, dy, dz);
      v[k + 1] = along(c.up, dx, dy, dz);
      v[k + 2] = along(c.forward, dx, dy, dz);
    }
    if (v[2] < c.near && v[5] < c.near && v[8] < c.near) return;
    if (v[2] >= c.near && v[5] >= c.near && v[8] >= c.near) {
      for (let k = 0; k < 9; k += 3) {
        const z = v[k + 2];
        p[k] = ((v[k] * c.distance) / z - c.x0) * kx;
        p[k + 1] = H - ((v[k + 1] * c.distance) / z - c.y0) * ky;
        p[k + 2] = -1 / z; // straight across the picture, unlike z itself
      }
      return fill(id, color, glass, lit, looks);
    }
    const cut: number[] = [];
      for (let i = 0; i < 3; i++) {
        const a = i * 3, b = ((i + 1) % 3) * 3;
        const ina = v[a + 2] >= c.near;
        if (ina) cut.push(v[a], v[a + 1], v[a + 2]);
        if (ina !== v[b + 2] >= c.near) {
          const s = (c.near - v[a + 2]) / (v[b + 2] - v[a + 2]);
          cut.push(v[a] + (v[b] - v[a]) * s, v[a + 1] + (v[b + 1] - v[a + 1]) * s, c.near);
        }
      }
    for (let i = 3; i + 5 < cut.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const at = k === 0 ? 0 : i + (k - 1) * 3;
        const z = cut[at + 2];
        p[k * 3] = ((cut[at] * c.distance) / z - c.x0) * kx;
        p[k * 3 + 1] = H - ((cut[at + 1] * c.distance) / z - c.y0) * ky;
        p[k * 3 + 2] = -1 / z;
      }
      fill(id, color, glass, lit, looks);
    }
  };
  const corner = new Float64Array(9);
  // Is any of it in the picture? Tested on the box around each mesh, which spares most of the work.
  const visible = (q: Piece): boolean => {
    if (!camera) return true;
    const o = q.origin ?? [0, 0, 0];
    const a = [Infinity, Infinity, Infinity];
    const b = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < q.positions.length; i++) {
      const k = i % 3;
      const v = q.positions[i];
      if (v < a[k]) a[k] = v;
      if (v > b[k]) b[k] = v;
    }
    const out = [0, 0, 0, 0, 0];
    for (let i = 0; i < 8; i++) {
      const dx = (i & 1 ? b[0] : a[0]) + o[0] - camera.eye[0];
      const dy = -((i & 2 ? b[2] : a[2]) + o[2]) - camera.eye[1];
      const dz = (i & 4 ? b[1] : a[1]) + o[1] - camera.eye[2];
      const z = along(camera.forward, dx, dy, dz) / camera.distance;
      const x = along(camera.right, dx, dy, dz);
      const y = along(camera.up, dx, dy, dz);
      if (z * camera.distance < camera.near) out[0]++;
      if (x < camera.x0 * z) out[1]++;
      if (x > camera.x1 * z) out[2]++;
      if (y < camera.y0 * z) out[3]++;
      if (y > camera.y1 * z) out[4]++;
    }
    return !out.includes(8);
  };
  const shown = items.flatMap(({ id, pieces }) => {
    const l = [...pieces].filter(visible);
    return l.length ? [{ id, pieces: l }] : [];
  });
  const pass = (glass: boolean, ghosts = false) => {
    for (const { id, pieces } of shown) {
      if ((faded?.has(id) ?? false) !== ghosts) continue;
      for (const q of pieces) {
        const color = q.color ?? [0.8, 0.8, 0.8, 1];
        if (!ghosts && color[3] < 0.95 !== glass) continue;
        const o = q.origin ?? [0, 0, 0];
        const count = q.indices?.length ?? q.positions.length / 3;
        for (let i = 0; i + 2 < count; i += 3) {
          for (let k = 0; k < 3; k++) {
            const v = (q.indices ? q.indices[i + k] : i + k) * 3;
            // Renderer axes (Y up) to plan and height.
            if (!project) {
              corner[k * 3] = q.positions[v] + o[0];
              corner[k * 3 + 1] = -(q.positions[v + 2] + o[2]);
              corner[k * 3 + 2] = q.positions[v + 1] + o[1];
              continue;
            }
            const [r, u, d] = project(q.positions[v] + o[0], -(q.positions[v + 2] + o[2]), q.positions[v + 1] + o[1]);
            p[k * 3] = r * kx;
            p[k * 3 + 1] = H - u * ky;
            p[k * 3 + 2] = d;
          }
          if (project) fill(id, color, glass);
          else inView(id, corner, color, glass);
        }
      }
    }
  };
  pass(false);
  pass(true);
  const dark = outlines();
  // Things in front of a point go on a sheet of their own, laid over the rest as if they were glass.
  if (shown.some(({ id }) => faded?.has(id))) {
    const ghost = layer();
    ({ depth, owner, face, rgb } = ghost);
    pass(false, true);
    const lines = outlines();
    ({ depth, owner, face, rgb } = base);
    for (let i = 0; i < n; i++) {
      const line = lines[i] > 0;
      // In a flat picture the top and left outlines fall on the pixel just outside the object.
      const rim = line && !camera && (ghost.depth[i + 1] < depth[i + 1] || ghost.depth[i + W] < depth[i + W]);
      if (!(ghost.depth[i] < depth[i]) && !rim) continue;
      const k = line ? GHOST_LINE : GHOST;
      const shade = dark[i] === 2 ? 0.35 : dark[i] ? 0.72 : 1;
      dark[i] = 0;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = rgb[i * 3 + c] * shade * (1 - k) + ghost.rgb[i * 3 + c] * (line ? 0.3 : 1) * k;
    }
  }

  // Lines where one object ends, a surface turns, or something stands in front.
  function outlines() {
    const dark = new Uint8Array(n);
    for (let y = 0; y < H - 1; y++)
      for (let x = 0; x < W - 1; x++) {
        const i = y * W + x;
        for (let step = 0; step < 2; step++) {
          const j = step ? i + W : i + 1;
          if (camera) {
            // A slanting floor changes depth from pixel to pixel; only a break in that change is an edge.
            const h = step ? i - W : i - 1;
            if (h < 0 || (depth[i] === Infinity && depth[j] === Infinity)) continue;
            const bend = Math.abs(depth[h] - 2 * depth[i] + depth[j]) / (depth[i] * depth[i]);
            if (!(bend < STEP * 2)) dark[i] = 2;
            else if (face[i] !== face[j]) dark[i] = owner[i] !== owner[j] ? 2 : Math.max(dark[i], 1);
            else if (owner[i] !== owner[j] && bend > 0.004) dark[i] = Math.max(dark[i], 1);
            continue;
          }
          const jump = Math.abs(depth[i] - depth[j]) > STEP;
          if ((owner[i] !== owner[j] && (jump || face[i] !== face[j] || Math.abs(depth[i] - depth[j]) > 0.004)) || jump) dark[i] = 2;
          else if (face[i] !== face[j] && dark[i] < 1) dark[i] = 1;
        }
      }
    return dark;
  }

  const width = W / SMOOTH;
  const height = H / SMOOTH;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      data[o + 3] = 255;
      if (inside && !inside(((x + 0.5) * wide) / width, high - ((y + 0.5) * high) / height)) {
        data[o] = data[o + 1] = data[o + 2] = 255;
        continue;
      }
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let a = 0; a < SMOOTH; a++)
          for (let b = 0; b < SMOOTH; b++) {
            const i = (y * SMOOTH + a) * W + x * SMOOTH + b;
            sum += rgb[i * 3 + c] * (dark[i] === 2 ? 0.35 : dark[i] ? 0.72 : 1);
          }
        data[o + c] = sum / (SMOOTH * SMOOTH);
      }
    }
  return { data, width, height };
}

export const insidePolygon = (l: P2[]) => (x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++)
    if (l[i][1] > y !== l[j][1] > y && x < ((l[j][0] - l[i][0]) * (y - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) hit = !hit;
  return hit;
};
