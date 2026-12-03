// lib/ifc-generator.ts
//
// IFC4X3_ADD2 writer: one IFCSPACE per real room, grouped into IFCZONEs that
// mirror the main process zones, laid out per storey around the model origin.
// No walls, no slabs.
//
// Layout rules
//   * Rooms linked by arrows (predecessors / successors) are placed next to
//     each other (connectivity-ordered snake packing).
//   * Each main process zone (a direct child group of a storey) becomes one
//     compact block; blocks are themselves ordered by the arrows between
//     their rooms and packed with `zoneGap` between them.
//   * Each storey is centred on X/Y = 0; ground storey at Z = 0.
//   * Everything is written in METRES (stored values are base units, m / m²).
//
// GlobalIds
//   Standard IFC GlobalIds: a 128-bit UUID (RFC 4122, version 5 layout)
//   compressed to the 22-character IFC base-64 form — the same algorithm as
//   IfcOpenShell / buildingSMART. They are derived deterministically from the
//   node id, so re-exporting the same model gives the same GlobalIds.
//
// Space geometry (Bonsai-friendly)
//   * Each space is a closed box mesh: IfcPolygonalFaceSet (8 vertices,
//     6 quad faces), representation type 'Tessellation'. In Bonsai, Tab puts
//     the object in normal Blender mesh edit mode, so height (and any other
//     dimension) is edited by moving vertices / scaling the top face.
//   * Body lives in a 'Body' / MODEL_VIEW IfcGeometricRepresentationSubContext.
//   * Qto_SpaceBaseQuantities carries the as-exported Height / areas / volumes.
//
// IMPORTANT — attribute order for IfcSpace / IfcBuildingStorey / IfcBuilding /
// IfcSite:
//   GlobalId, OwnerHistory, Name, Description, ObjectType,
//   ObjectPlacement, Representation, LongName, CompositionType, ...
// (IfcProject has no placement/representation, so its LongName is index 5.)

import type { ProcessData, ProcessNode } from "./process-utils";
import { resolveNodeValueDef } from "./process-utils";

const IFC_SCHEMA = "IFC4X3_ADD2";

const DEFAULT_STOREY_HEIGHT_M = 3.0;
const DEFAULT_WALL_THICKNESS_M = 0.2;
const DEFAULT_ZONE_GAP_M = 1.0;
/** Side length (m) used when a room has no usable dimensions. */
const FALLBACK_ROOM_SIDE_M = 4;
const NO_ZONE = "__no_zone__";

export interface IfcExportOptions {
  /** Floor-to-floor height for every storey, in metres. Must be > 0. Defaults to 3 m. */
  storeyHeight?: number;
  /** Gap between adjacent spaces in a zone (stands in for wall thickness). >= 0. Defaults to 0.2 m. */
  wallThickness?: number;
  /** Gap between neighbouring zones, in metres. >= 0. Defaults to 1 m. */
  zoneGap?: number;
  /** Centre each storey's layout on (0,0). Defaults to true. */
  centerOnOrigin?: boolean;
}

function normalizePositive(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeNonNegative(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/* ─── String / number helpers ───────────────────────────────── */

function ifcString(s: string): string {
  const str = String(s ?? "");

  if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(str)) {
    throw new Error(
      `IFC string contains control characters that cannot be encoded: ${JSON.stringify(
        str.slice(0, 60),
      )}`,
    );
  }

  // Non-ASCII → \X2\....\X0\ (ISO 10303-21), so the file stays pure ASCII.
  let out = "";
  for (const ch of str) {
    const cp = ch.codePointAt(0)!;
    if (ch === "\\") out += "\\\\";
    else if (ch === "'") out += "''";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") continue;
    else if (ch === "\t") out += "\\t";
    else if (cp > 126) {
      if (cp > 0xffff) {
        const c = cp - 0x10000;
        const hi = 0xd800 + (c >> 10);
        const lo = 0xdc00 + (c & 0x3ff);
        out += `\\X2\\${hi.toString(16).toUpperCase().padStart(4, "0")}${lo
          .toString(16)
          .toUpperCase()
          .padStart(4, "0")}\\X0\\`;
      } else {
        out += `\\X2\\${cp.toString(16).toUpperCase().padStart(4, "0")}\\X0\\`;
      }
    } else out += ch;
  }
  return out;
}

function n6(n: number): string {
  if (!Number.isFinite(n)) {
    throw new Error(`Non-finite number passed to IFC writer: ${n}`);
  }
  const r = Math.round(n * 1e6) / 1e6;
  return (r === 0 ? 0 : r).toFixed(6);
}

function timestamp(): string {
  const d = new Date();
  const pad = (n: number) => n.toString().padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

/* ─── Standard IFC GlobalId ─────────────────────────────────── */

const IFC_GUID_ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** cyrb128 — 128-bit non-cryptographic string hash (4 × uint32). */
function hash128(str: string): [number, number, number, number] {
  let h1 = 1779033703,
    h2 = 3144134277,
    h3 = 1013904242,
    h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** 16 UUID bytes → 22-char IFC GlobalId (2 bits + 21 × 6 bits, standard compression). */
function uuidBytesToIfcGuid(bytes: number[]): string {
  const bits =
    "0000" + bytes.map((b) => b.toString(2).padStart(8, "0")).join("");
  let out = "";
  for (let i = 0; i < 22; i++) {
    out += IFC_GUID_ALPHABET[parseInt(bits.slice(i * 6, i * 6 + 6), 2)];
  }
  return out;
}

/** Deterministic, standards-conformant IFC GlobalId for a string key. */
function ifcGuidFromKey(key: string): string {
  const words = hash128(key);
  const bytes: number[] = [];
  words.forEach((w) => {
    bytes.push((w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255);
  });
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // UUID version 5 (name-based)
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  return uuidBytesToIfcGuid(bytes);
}

/* ─── STEP line validation ──────────────────────────────────── */

function splitArgs(line: string): string[] {
  const start = line.indexOf("(");
  const end = line.lastIndexOf(")");
  if (start < 0 || end < 0) return [];
  const body = line.slice(start + 1, end);

  const args: string[] = [];
  let depth = 0;
  let inString = false;
  let current = "";

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "'") {
      inString = !inString;
      current += ch;
      continue;
    }
    if (!inString) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (ch === "," && depth === 0) {
        args.push(current);
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.length > 0) args.push(current);
  return args;
}

function validateSpatialLine(
  entityName: string,
  line: string,
  longNameIndex: number,
): void {
  const args = splitArgs(line);
  if (args.length <= longNameIndex) {
    throw new Error(
      `${entityName} emitted with too few arguments (need at least ${
        longNameIndex + 1
      }, got ${args.length}): ${line}`,
    );
  }
  const longName = args[longNameIndex].trim();
  const isString = longName.startsWith("'") && longName.endsWith("'");
  if (!isString && longName !== "$") {
    throw new Error(
      `${entityName}.LongName must be a string or $, got "${longName}". Full line: ${line}`,
    );
  }
}

/* ─── Tree shape detection ──────────────────────────────────── */

function subtreeIsDeep(node: ProcessNode): boolean {
  const children = node.children ?? [];
  if (children.length === 0) return false;
  return children.some((c) => (c.children ?? []).length > 0);
}

function isRealRoom(node: ProcessNode): boolean {
  if ((node.children ?? []).length > 0) return false;
  const hasDims =
    typeof node.factor1 === "number" || typeof node.factor2 === "number";
  const hasValue =
    typeof node.value === "number" && Number.isFinite(node.value);
  return hasDims || hasValue;
}

/* ─── Room size (metres) ────────────────────────────────────── */

function positive(n: unknown): number | null {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Width (X) × depth (Y) in metres. Only AREA-type leaves have length/breadth
 * factors; other value types (cost = quantity × rate, …) get a default square.
 */
function roomSize(
  node: ProcessNode,
  documentDef: ProcessData["valueDef"],
): { w: number; d: number } {
  const def = resolveNodeValueDef(node, documentDef);
  const isArea = (def.id ?? "area") === "area";
  if (!isArea) return { w: FALLBACK_ROOM_SIDE_M, d: FALLBACK_ROOM_SIDE_M };

  const f1 = positive(node.factor1);
  const f2 = positive(node.factor2);
  const v = positive(node.value) ?? positive(node.area);

  if (f1 && f2) return { w: f1, d: f2 };
  if (v) {
    if (f1) return { w: f1, d: v / f1 };
    if (f2) return { w: v / f2, d: f2 };
    const s = Math.sqrt(v);
    return { w: s, d: s };
  }
  return { w: f1 ?? FALLBACK_ROOM_SIDE_M, d: f2 ?? FALLBACK_ROOM_SIDE_M };
}

/* ─── Leaf collection (storeys + main process zones) ────────── */

type LeafEntry = {
  node: ProcessNode;
  storey: string;
  indexInStorey: number;
  /** Main process zone (direct child group of the storey), or null. */
  zoneId: string | null;
  zoneLabel: string | null;
};

function collectLeaves(root: ProcessNode): LeafEntry[] {
  const out: LeafEntry[] = [];

  if (subtreeIsDeep(root)) {
    (root.children ?? []).forEach((level1) => {
      const rooms: Array<{ node: ProcessNode; zone: ProcessNode | null }> = [];

      const gather = (n: ProcessNode, zone: ProcessNode | null) => {
        const cs = n.children ?? [];
        if (cs.length === 0) {
          if (isRealRoom(n)) rooms.push({ node: n, zone });
          return;
        }
        cs.forEach((c) => gather(c, zone));
      };

      (level1.children ?? []).forEach((child) => {
        const isGroup = (child.children ?? []).length > 0;
        gather(child, isGroup ? child : null);
      });
      // level1 itself being a room (no children) is not a storey of rooms.

      rooms.forEach(({ node, zone }, i) => {
        out.push({
          node,
          storey: level1.label,
          indexInStorey: i,
          zoneId: zone ? zone.id : null,
          zoneLabel: zone ? zone.label : null,
        });
      });
    });
    return out;
  }

  const storeyName = root.label || "Level 1";
  let counter = 0;
  const walk = (node: ProcessNode) => {
    const children = node.children ?? [];
    if (children.length === 0) {
      if (isRealRoom(node)) {
        out.push({
          node,
          storey: storeyName,
          indexInStorey: counter++,
          zoneId: null,
          zoneLabel: null,
        });
      }
      return;
    }
    children.forEach(walk);
  };
  (root.children ?? []).forEach(walk);
  return out;
}

/* ─── Arrow relationships between rooms ─────────────────────── */

type Adjacency = Map<string, Set<string>>;

function linkInto(adj: Adjacency, a: string, b: string) {
  if (a === b) return;
  if (!adj.has(a)) adj.set(a, new Set());
  if (!adj.has(b)) adj.set(b, new Set());
  adj.get(a)!.add(b);
  adj.get(b)!.add(a);
}

/** Undirected room↔room adjacency from predecessors/successors (groups expand to their leaves). */
function buildLeafAdjacency(root: ProcessNode): Adjacency {
  const byId = new Map<string, ProcessNode>();
  const index = (n: ProcessNode) => {
    byId.set(n.id, n);
    (n.children ?? []).forEach(index);
  };
  index(root);

  const leafIdsOf = (n: ProcessNode): string[] => {
    const cs = n.children ?? [];
    return cs.length === 0 ? [n.id] : cs.flatMap(leafIdsOf);
  };

  const adj: Adjacency = new Map();
  byId.forEach((node) => {
    const fromLeaves = leafIdsOf(node);
    [...(node.successors ?? []), ...(node.predecessors ?? [])].forEach(
      (otherId) => {
        const other = byId.get(otherId);
        if (!other) return;
        const toLeaves = leafIdsOf(other);
        fromLeaves.forEach((a) => toLeaves.forEach((b) => linkInto(adj, a, b)));
      },
    );
  });
  return adj;
}

/**
 * Order items so connected ones are consecutive: start at the most connected,
 * keep walking to unvisited neighbours (backtracking along the path when
 * stuck); unconnected items follow.
 */
function orderByConnectivity<T>(
  items: T[],
  idOf: (t: T) => string,
  adj: Adjacency,
): T[] {
  const inGroup = new Set(items.map(idOf));
  const originalIdx = new Map(items.map((t, i) => [idOf(t), i]));
  const byId = new Map(items.map((t) => [idOf(t), t]));
  const neighbours = (id: string): string[] =>
    [...(adj.get(id) ?? [])].filter((n) => inGroup.has(n));

  const visited = new Set<string>();
  const order: T[] = [];

  const nextUnvisited = (id: string): string | null => {
    const c = neighbours(id)
      .filter((n) => !visited.has(n))
      .sort((a, b) => originalIdx.get(a)! - originalIdx.get(b)!);
    return c.length > 0 ? c[0] : null;
  };

  while (order.length < items.length) {
    const start = items
      .filter((t) => !visited.has(idOf(t)))
      .sort(
        (a, b) =>
          neighbours(idOf(b)).length - neighbours(idOf(a)).length ||
          originalIdx.get(idOf(a))! - originalIdx.get(idOf(b))!,
      )[0];

    visited.add(idOf(start));
    order.push(start);

    let progressed = true;
    while (progressed) {
      progressed = false;
      for (let i = order.length - 1; i >= 0; i--) {
        const nxt = nextUnvisited(idOf(order[i]));
        if (nxt) {
          visited.add(nxt);
          order.push(byId.get(nxt)!);
          progressed = true;
          break;
        }
      }
    }
  }
  return order;
}

/* ─── Layout — snake packer + zone blocks ───────────────────── */

type Box = { w: number; d: number };

/**
 * Pack boxes (already in the desired order) into rows of ≈⌈√N⌉ items.
 * Odd rows run right→left and are right-aligned, so the last item of one row
 * sits beside the first of the next. Lower-left of the pack is (0,0).
 */
function snakePack<T extends Box>(
  items: T[],
  gap: number,
): { pos: Array<{ item: T; x: number; y: number }>; w: number; d: number } {
  const count = items.length;
  if (count === 0) return { pos: [], w: 0, d: 0 };

  const colsTarget = Math.max(1, Math.ceil(Math.sqrt(count)));
  const avgWidth = items.reduce((s, r) => s + r.w, 0) / count;
  const targetRowWidth = avgWidth * colsTarget + gap * (colsTarget - 1) + 1e-6;

  const rows: T[][] = [];
  let current: T[] = [];
  let currentW = 0;
  items.forEach((r) => {
    const needed = current.length === 0 ? r.w : currentW + gap + r.w;
    if (current.length > 0 && needed > targetRowWidth) {
      rows.push(current);
      current = [];
      currentW = 0;
    }
    currentW = current.length === 0 ? r.w : currentW + gap + r.w;
    current.push(r);
  });
  if (current.length > 0) rows.push(current);

  const rowWidths = rows.map(
    (row) => row.reduce((s, r) => s + r.w, 0) + gap * Math.max(0, row.length - 1),
  );
  const maxW = Math.max(...rowWidths);

  const pos: Array<{ item: T; x: number; y: number }> = [];
  let cursorY = 0;
  rows.forEach((row, rowIdx) => {
    const rowDepth = Math.max(...row.map((r) => r.d));
    const reversed = rowIdx % 2 === 1;
    const seq = reversed ? [...row].reverse() : row;
    let cursorX = reversed ? maxW - rowWidths[rowIdx] : 0;
    seq.forEach((r) => {
      pos.push({ item: r, x: cursorX, y: cursorY });
      cursorX += r.w + gap;
    });
    cursorY += rowDepth + gap;
  });

  return { pos, w: maxW, d: Math.max(0, cursorY - gap) };
}

type Placed = {
  leaf: LeafEntry;
  x: number; // lower-left corner, metres, relative to the storey origin
  y: number;
  w: number;
  d: number;
  h: number;
};

type ZoneLayout = {
  key: string;
  id: string | null;
  label: string | null;
  x: number;
  y: number;
  w: number;
  d: number;
  leafIds: string[];
  netArea: number;
};

type StoreyLayout = {
  storey: string;
  z: number;
  placed: Placed[];
  zones: ZoneLayout[];
};

function layoutLeaves(
  leaves: LeafEntry[],
  storeyHeight: number,
  gap: number,
  zoneGap: number,
  adjacency: Adjacency,
  documentDef: ProcessData["valueDef"],
  centerOnOrigin: boolean,
): StoreyLayout[] {
  const byStorey = new Map<string, LeafEntry[]>();
  const storeyOrder: string[] = [];
  leaves.forEach((l) => {
    if (!byStorey.has(l.storey)) {
      byStorey.set(l.storey, []);
      storeyOrder.push(l.storey);
    }
    byStorey.get(l.storey)!.push(l);
  });

  return storeyOrder.map((storeyLabel, storeyIdx) => {
    const group = byStorey.get(storeyLabel)!;
    const zBase = storeyIdx * storeyHeight;

    const sized = group.map((leaf) => ({
      leaf,
      ...roomSize(leaf.node, documentDef),
    }));
    type Sized = (typeof sized)[number];

    // 1. Group rooms by main process zone (first-appearance order).
    const zoneMap = new Map<
      string,
      { key: string; id: string | null; label: string | null; rooms: Sized[] }
    >();
    sized.forEach((r) => {
      const key = r.leaf.zoneId ?? NO_ZONE;
      if (!zoneMap.has(key)) {
        zoneMap.set(key, {
          key,
          id: r.leaf.zoneId,
          label: r.leaf.zoneLabel,
          rooms: [],
        });
      }
      zoneMap.get(key)!.rooms.push(r);
    });

    // 2. Pack each zone's rooms into a compact block.
    const blocks = [...zoneMap.values()].map((z) => {
      const ordered = orderByConnectivity(z.rooms, (r) => r.leaf.node.id, adjacency);
      const pack = snakePack(ordered, gap);
      return { ...z, pack, w: pack.w, d: pack.d };
    });

    // 3. Arrows between rooms of different zones pull those zones together.
    const zoneOfRoom = new Map(
      sized.map((r) => [r.leaf.node.id, r.leaf.zoneId ?? NO_ZONE]),
    );
    const zoneAdj: Adjacency = new Map();
    sized.forEach((r) => {
      const zr = zoneOfRoom.get(r.leaf.node.id)!;
      (adjacency.get(r.leaf.node.id) ?? new Set<string>()).forEach((o) => {
        const zo = zoneOfRoom.get(o);
        if (zo && zo !== zr) linkInto(zoneAdj, zr, zo);
      });
    });

    const orderedBlocks = orderByConnectivity(blocks, (b) => b.key, zoneAdj);
    const outer = snakePack(orderedBlocks, zoneGap);

    // 4. Centre on origin.
    const dx = centerOnOrigin ? -outer.w / 2 : 0;
    const dy = centerOnOrigin ? -outer.d / 2 : 0;

    const placed: Placed[] = [];
    const zones: ZoneLayout[] = [];

    outer.pos.forEach(({ item: block, x: bx, y: by }) => {
      block.pack.pos.forEach(({ item: r, x, y }) => {
        placed.push({
          leaf: r.leaf,
          x: bx + x + dx,
          y: by + y + dy,
          w: r.w,
          d: r.d,
          h: storeyHeight,
        });
      });
      zones.push({
        key: block.key,
        id: block.id,
        label: block.label,
        x: bx + dx,
        y: by + dy,
        w: block.w,
        d: block.d,
        leafIds: block.rooms.map((r) => r.leaf.node.id),
        netArea: block.rooms.reduce((s, r) => s + r.w * r.d, 0),
      });
    });

    return { storey: storeyLabel, z: zBase, placed, zones };
  });
}

/* ─── Writer ────────────────────────────────────────────────── */

export function generateIfc(
  data: ProcessData,
  rootNode: ProcessNode,
  options?: IfcExportOptions,
): string {
  const storeyHeight = normalizePositive(options?.storeyHeight, DEFAULT_STOREY_HEIGHT_M);
  const wallThickness = normalizeNonNegative(options?.wallThickness, DEFAULT_WALL_THICKNESS_M);
  const zoneGap = normalizeNonNegative(options?.zoneGap, DEFAULT_ZONE_GAP_M);
  const centerOnOrigin = options?.centerOnOrigin ?? true;

  const lines: string[] = [];
  let nextId = 1;

  const emit = (entity: string): number => {
    const id = nextId++;
    const line = `#${id}= ${entity};`;
    lines.push(line);
    return id;
  };

  // Standard GlobalIds, stable per (model, key); duplicates are a hard error.
  const namespace = `${data.title ?? ""}|${rootNode.id ?? ""}`;
  const usedGuids = new Set<string>();
  const guid = (key: string): string => {
    const g = ifcGuidFromKey(`${namespace}|${key}`);
    if (!/^[0-3][0-9A-Za-z_$]{21}$/.test(g)) {
      throw new Error(`Generated invalid IFC GlobalId "${g}" for key ${key}`);
    }
    if (usedGuids.has(g)) {
      throw new Error(`Duplicate IFC GlobalId generated for key ${key}`);
    }
    usedGuids.add(g);
    return g;
  };

  /* ── Header ─────────────────────────────────────────────── */
  const fileHeader: string[] = [
    "ISO-10303-21;",
    "HEADER;",
    `FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');`,
    `FILE_NAME('${ifcString(data.title || "model.ifc")}','${timestamp()}',('modelflick'),('modelflick'),'modelflick-process-editor','modelflick-process-editor','');`,
    `FILE_SCHEMA(('${IFC_SCHEMA}'));`,
    "ENDSEC;",
    "DATA;",
  ];

  /* ── Core spatial structure ────────────────────────────── */

  const personId = emit(`IFCPERSON($,'modelflick',$,$,$,$,$,$)`);
  const orgId = emit(`IFCORGANIZATION($,'modelflick',$,$,$)`);
  const personOrgId = emit(`IFCPERSONANDORGANIZATION(#${personId},#${orgId},$)`);
  const appId = emit(`IFCAPPLICATION(#${orgId},'1.0','Process Editor','MFPE')`);
  const ownerHistoryId = emit(
    `IFCOWNERHISTORY(#${personOrgId},#${appId},$,.ADDED.,$,$,$,${Math.floor(
      Date.now() / 1000,
    )})`,
  );

  // Plain SI units — every length in this file is metres.
  const unitLenId = emit(`IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`);
  const unitAreaId = emit(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`);
  const unitVolId = emit(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`);
  const unitAngleId = emit(`IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)`);
  const unitAssignId = emit(
    `IFCUNITASSIGNMENT((#${unitLenId},#${unitAreaId},#${unitVolId},#${unitAngleId}))`,
  );

  const originPtId = emit(`IFCCARTESIANPOINT((0.,0.,0.))`);
  const worldXAxisId = emit(`IFCDIRECTION((1.,0.,0.))`);
  const worldZAxisId = emit(`IFCDIRECTION((0.,0.,1.))`);
  const worldPlacementId = emit(
    `IFCAXIS2PLACEMENT3D(#${originPtId},#${worldZAxisId},#${worldXAxisId})`,
  );
  const contextId = emit(
    `IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#${worldPlacementId},$)`,
  );
  // 'Body' sub-context (MODEL_VIEW) — this is what Bonsai looks up to find /
  // edit a Body representation.
  const bodyContextId = emit(
    `IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#${contextId},$,.MODEL_VIEW.,$)`,
  );

  const projectEntity =
    `IFCPROJECT('${guid("project")}',#${ownerHistoryId},'${ifcString(
      data.title || "Project",
    )}','${ifcString(data.description ?? "")}',$,$,$,(#${contextId}),#${unitAssignId})`;
  validateSpatialLine("IfcProject", projectEntity, 5);
  const projectId = emit(projectEntity);

  const sitePlacementId = emit(`IFCLOCALPLACEMENT($,#${worldPlacementId})`);
  const siteEntity =
    `IFCSITE('${guid("site")}',#${ownerHistoryId},'Site',$,$,#${sitePlacementId},$,$,.ELEMENT.,$,$,$,$,$)`;
  validateSpatialLine("IfcSite", siteEntity, 7);
  const siteId = emit(siteEntity);

  const buildingPlacementId = emit(
    `IFCLOCALPLACEMENT(#${sitePlacementId},#${worldPlacementId})`,
  );
  const buildingEntity =
    `IFCBUILDING('${guid("building")}',#${ownerHistoryId},'${ifcString(
      rootNode.label || "Building",
    )}',$,$,#${buildingPlacementId},$,$,.ELEMENT.,$,$,$)`;
  validateSpatialLine("IfcBuilding", buildingEntity, 7);
  const buildingId = emit(buildingEntity);

  /* ── Storeys + spaces ──────────────────────────────────── */

  const leaves = collectLeaves(rootNode);
  const adjacency = buildLeafAdjacency(rootNode);
  const storeyLayouts = layoutLeaves(
    leaves,
    storeyHeight,
    wallThickness,
    zoneGap,
    adjacency,
    data.valueDef,
    centerOnOrigin,
  );

  const prop = (name: string, typed: string): number =>
    emit(`IFCPROPERTYSINGLEVALUE('${name}',$,${typed},$)`);

  // Short, unique room codes: zone prefix (first 3 letters/digits, upper-case;
  // "RM" when unzoned) + running number per prefix.
  const codeCounters = new Map<string, number>();
  const roomCode = (leaf: LeafEntry): string => {
    const prefix =
      (leaf.zoneLabel ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "RM";
    const n = (codeCounters.get(prefix) ?? 0) + 1;
    codeCounters.set(prefix, n);
    return `${prefix}-${String(n).padStart(2, "0")}`;
  };

  const storeyIds: number[] = [];
  const spacesPerStorey: number[][] = [];
  const spaceIdByLeaf = new Map<string, number>();

  storeyLayouts.forEach((layout, storeyIdx) => {
    const storeyZ = layout.z;

    const storeyOriginId = emit(`IFCCARTESIANPOINT((0.,0.,${n6(storeyZ)}))`);
    const storeyAxisId = emit(
      `IFCAXIS2PLACEMENT3D(#${storeyOriginId},#${worldZAxisId},#${worldXAxisId})`,
    );
    const storeyPlacementId = emit(
      `IFCLOCALPLACEMENT(#${buildingPlacementId},#${storeyAxisId})`,
    );

    const storeyEntity =
      `IFCBUILDINGSTOREY('${guid(`storey:${storeyIdx}:${layout.storey}`)}',#${ownerHistoryId},'${ifcString(
        layout.storey,
      )}',$,$,#${storeyPlacementId},$,$,.ELEMENT.,${n6(storeyZ)})`;
    validateSpatialLine("IfcBuildingStorey", storeyEntity, 7);
    const storeyId = emit(storeyEntity);
    storeyIds.push(storeyId);

    const idsForSpaces: number[] = [];

    layout.placed.forEach((p) => {
      const node = p.leaf.node;
      const { x, y, w, d, h } = p;
      const key = `space:${node.id}`;

      // Placement carries the room's lower-left corner.
      const spaceOriginId = emit(`IFCCARTESIANPOINT((${n6(x)},${n6(y)},0.))`);
      const spaceAxisId = emit(
        `IFCAXIS2PLACEMENT3D(#${spaceOriginId},#${worldZAxisId},#${worldXAxisId})`,
      );
      const spacePlacementId = emit(
        `IFCLOCALPLACEMENT(#${storeyPlacementId},#${spaceAxisId})`,
      );

      // Closed box mesh, lower-left-bottom corner at the local origin.
      // 1-based vertex indices: 1-4 bottom (CCW from above), 5-8 top.
      const pointList = emit(
        `IFCCARTESIANPOINTLIST3D((` +
          [
            [0, 0, 0],
            [w, 0, 0],
            [w, d, 0],
            [0, d, 0],
            [0, 0, h],
            [w, 0, h],
            [w, d, h],
            [0, d, h],
          ]
            .map(([px, py, pz]) => `(${n6(px)},${n6(py)},${n6(pz)})`)
            .join(",") +
          `),$)`,
      );
      // Outward-facing quads.
      const faceIdx = [
        [1, 4, 3, 2], // bottom
        [5, 6, 7, 8], // top
        [1, 2, 6, 5], // front  (-Y)
        [2, 3, 7, 6], // right  (+X)
        [3, 4, 8, 7], // back   (+Y)
        [4, 1, 5, 8], // left   (-X)
      ];
      const faceIds = faceIdx.map((f) =>
        emit(`IFCINDEXEDPOLYGONALFACE((${f.join(",")}))`),
      );
      const faceSetId = emit(
        `IFCPOLYGONALFACESET(#${pointList},.T.,(${faceIds
          .map((id) => `#${id}`)
          .join(",")}),$)`,
      );
      const shapeRepId = emit(
        `IFCSHAPEREPRESENTATION(#${bodyContextId},'Body','Tessellation',(#${faceSetId}))`,
      );
      const productDefId = emit(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${shapeRepId}))`);

      const spaceEntity =
        `IFCSPACE('${guid(key)}',#${ownerHistoryId},'${ifcString(
          node.label,
        )}','${ifcString(node.description ?? "")}',$,#${spacePlacementId},#${productDefId},$,.ELEMENT.,.SPACE.,$)`;
      validateSpatialLine("IfcSpace", spaceEntity, 7);
      const spaceId = emit(spaceEntity);
      idsForSpaces.push(spaceId);
      spaceIdByLeaf.set(node.id, spaceId);

      // Pset_SpaceCommon: Reference = short room code (e.g. WAR-03),
      // NetPlannedArea = the room's planned footprint in m².
      const refProp = prop("Reference", `IFCIDENTIFIER('${roomCode(p.leaf)}')`);
      const areaProp = prop("NetPlannedArea", `IFCAREAMEASURE(${n6(w * d)})`);
      const psetId = emit(
        `IFCPROPERTYSET('${guid(`pset:${key}`)}',#${ownerHistoryId},'Pset_SpaceCommon',$,(#${refProp},#${areaProp}))`,
      );
      emit(
        `IFCRELDEFINESBYPROPERTIES('${guid(`pset-rel:${key}`)}',#${ownerHistoryId},$,$,(#${spaceId}),#${psetId})`,
      );

      // Qto_SpaceBaseQuantities (metres / m² / m³).
      const area = w * d;
      const q = [
        emit(`IFCQUANTITYLENGTH('Height',$,$,${n6(h)},$)`),
        emit(`IFCQUANTITYAREA('GrossFloorArea',$,$,${n6(area)},$)`),
        emit(`IFCQUANTITYAREA('NetFloorArea',$,$,${n6(area)},$)`),
        emit(`IFCQUANTITYVOLUME('GrossVolume',$,$,${n6(area * h)},$)`),
        emit(`IFCQUANTITYVOLUME('NetVolume',$,$,${n6(area * h)},$)`),
      ];
      const qtoId = emit(
        `IFCELEMENTQUANTITY('${guid(`qto:${key}`)}',#${ownerHistoryId},'Qto_SpaceBaseQuantities',$,$,(${q
          .map((id) => `#${id}`)
          .join(",")}))`,
      );
      emit(
        `IFCRELDEFINESBYPROPERTIES('${guid(`qto-rel:${key}`)}',#${ownerHistoryId},$,$,(#${spaceId}),#${qtoId})`,
      );
    });

    spacesPerStorey.push(idsForSpaces);
  });

  /* ── Zones (main process zones) ────────────────────────── */

  storeyLayouts.forEach((layout) => {
    layout.zones.forEach((z) => {
      if (z.id === null || z.label === null) return;
      const spaceIds = z.leafIds
        .map((id) => spaceIdByLeaf.get(id))
        .filter((v): v is number => v !== undefined);
      if (spaceIds.length === 0) return;

      const zoneKey = `zone:${z.id}`;
      // IfcZone: GlobalId, OwnerHistory, Name, Description, ObjectType, LongName
      const zoneId = emit(
        `IFCZONE('${guid(zoneKey)}',#${ownerHistoryId},'${ifcString(
          z.label,
        )}',$,$,'${ifcString(`${layout.storey} / ${z.label}`)}')`,
      );

      const zprops = [
        prop("Storey", `IFCLABEL('${ifcString(layout.storey)}')`),
        prop("Length", `IFCLENGTHMEASURE(${n6(z.w)})`),
        prop("Width", `IFCLENGTHMEASURE(${n6(z.d)})`),
        prop("GrossArea", `IFCAREAMEASURE(${n6(z.w * z.d)})`),
        prop("NetArea", `IFCAREAMEASURE(${n6(z.netArea)})`),
        prop("RoomCount", `IFCINTEGER(${spaceIds.length})`),
      ];
      const zpsetId = emit(
        `IFCPROPERTYSET('${guid(`pset:${zoneKey}`)}',#${ownerHistoryId},'ModelFlick_Zone',$,(${zprops
          .map((id) => `#${id}`)
          .join(",")}))`,
      );
      emit(
        `IFCRELDEFINESBYPROPERTIES('${guid(`pset-rel:${zoneKey}`)}',#${ownerHistoryId},$,$,(#${zoneId}),#${zpsetId})`,
      );
      // IfcRelAssignsToGroup: …, RelatedObjects, RelatedObjectsType, RelatingGroup
      emit(
        `IFCRELASSIGNSTOGROUP('${guid(`assign:${zoneKey}`)}',#${ownerHistoryId},$,$,(${spaceIds
          .map((id) => `#${id}`)
          .join(",")}),$,#${zoneId})`,
      );
    });
  });

  /* ── Aggregation (spaces are aggregated into storeys) ───── */

  emit(
    `IFCRELAGGREGATES('${guid("agg:project-site")}',#${ownerHistoryId},$,$,#${projectId},(#${siteId}))`,
  );
  emit(
    `IFCRELAGGREGATES('${guid("agg:site-building")}',#${ownerHistoryId},$,$,#${siteId},(#${buildingId}))`,
  );
  if (storeyIds.length > 0) {
    emit(
      `IFCRELAGGREGATES('${guid("agg:building-storeys")}',#${ownerHistoryId},$,$,#${buildingId},(${storeyIds
        .map((id) => `#${id}`)
        .join(",")}))`,
    );
  }

  // IfcSpace is a spatial element: it is DECOMPOSED from its storey with
  // IfcRelAggregates. (IfcRelContainedInSpatialStructure is only valid for
  // physical elements, so it is no longer emitted for spaces.)
  storeyIds.forEach((storeyId, idx) => {
    const ids = spacesPerStorey[idx] ?? [];
    if (ids.length === 0) return;
    emit(
      `IFCRELAGGREGATES('${guid(`agg:storey-spaces:${idx}`)}',#${ownerHistoryId},$,$,#${storeyId},(${ids
        .map((id) => `#${id}`)
        .join(",")}))`,
    );
  });

  /* ── Finish ─────────────────────────────────────────────── */

  return (
    fileHeader
      .concat(lines)
      .concat(["ENDSEC;", "END-ISO-10303-21;"])
      .join("\n") + "\n"
  );
}