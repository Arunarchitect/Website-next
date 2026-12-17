// Text for one object's label in Explain and Identify: name, class, size, material, description.
import {
  extractAllEntityAttributes,
  extractMaterialsOnDemand,
  extractQuantitiesOnDemand,
  extractRelationshipsOnDemand,
} from "@ifc-lite/parser";
import type { IfcDataStore, MaterialInfo } from "@ifc-lite/parser";
import type { LabelInfo } from "./explain";
import type { Box } from "./ifc-utils";

const MAX_ABOUT = 110; // characters of the description

// Classes whose plain name reads badly.
const KIND_NAMES: Record<string, string> = {
  BuildingElementProxy: "Object",
  FurnishingElement: "Furniture",
  SanitaryTerminal: "Sanitary fixture",
};

// "IfcWallStandardCase" -> "Wall", "IfcCurtainWall" -> "Curtain wall"
export function kindOf(ifcType: string): string {
  const name = ifcType.replace(/^Ifc/i, "").replace(/(StandardCase|ElementedCase)$/, "");
  if (KIND_NAMES[name]) return KIND_NAMES[name];
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function materialText(m: MaterialInfo | null): string {
  if (!m) return "";
  const parts = [
    ...(m.layers ?? []).map((l) => l.materialName || l.name),
    ...(m.profiles ?? []).map((p) => p.materialName || p.name),
    ...(m.constituents ?? []).map((c) => c.materialName || c.name),
    ...(m.materials ?? []).map((x) => x.name),
  ].filter((s): s is string => !!s);
  const names = [...new Set(parts)];
  if (!names.length) return m.name ?? "";
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
}

// Reading one object takes several lookups, so results are kept.
export function createDescriber(store: IfcDataStore, boxOf: (id: number) => Box | null) {
  const cache = new Map<number, LabelInfo>();
  const toMetres = store.lengthUnitScale ?? 1;
  const m = (v: number) => v.toFixed(2);

  function sizeRow(id: number, kind: string, attrs: Map<string, unknown>): [string, string] | null {
    // Doors and windows carry their own size.
    const w = Number(attrs.get("OverallWidth"));
    const h = Number(attrs.get("OverallHeight"));
    if (w > 0 && h > 0) return ["Size", `${m(w * toMetres)} × ${m(h * toMetres)} m`];

    const q = new Map<string, number>();
    for (const set of extractQuantitiesOnDemand(store, id))
      for (const x of set.quantities) if (!q.has(x.name)) q.set(x.name, Number(x.value));
    const dims = (
      [
        ["Length", "long"],
        ["Width", /wall|covering/i.test(kind) ? "thick" : "wide"],
        ["Depth", /slab/i.test(kind) ? "thick" : "deep"],
        ["Height", "high"],
      ] as const
    ).flatMap(([k, word]) => {
      const v = (q.get(k) ?? 0) * toMetres;
      return v > 0 ? [`${m(v)} m ${word}`] : [];
    });
    if (dims.length) return ["Size", dims.join(", ")];

    // Only the height of a bounding box is right for objects at an angle.
    const box = boxOf(id);
    const tall = box ? box.max.y - box.min.y : 0;
    return tall > 0.005 ? ["Height", `${m(tall)} m`] : null;
  }

  function read(id: number): LabelInfo {
    const attrs = new Map<string, unknown>(
      extractAllEntityAttributes(store, id).map((a) => [a.name, a.value]),
    );
    const type = extractRelationshipsOnDemand(store, id).relations?.find(
      (r) => r.relationshipType.toLowerCase() === "ifcreldefinesbytype",
    )?.entity.name;
    const kind = kindOf(store.entities.getTypeName(id) || "Object");

    const rows: [string, string][] = [];
    const size = sizeRow(id, kind, attrs);
    if (size) rows.push(size);
    const material = materialText(extractMaterialsOnDemand(store, id));
    if (material) rows.push(["Material", material]);
    const about = String(attrs.get("Description") ?? "").trim();
    if (about) rows.push(["About", about.length > MAX_ABOUT ? `${about.slice(0, MAX_ABOUT).trimEnd()}…` : about]);

    return { title: type || store.entities.getName(id) || kind, kind, rows };
  }

  return (id: number): LabelInfo => {
    let info = cache.get(id);
    if (!info) {
      try {
        info = read(id);
      } catch (e) {
        // One odd object must not stop the whole explanation.
        console.warn("label", id, e);
        info = { title: store.entities.getName(id) || `#${id}`, kind: "", rows: [] };
      }
      cache.set(id, info);
    }
    return info;
  };
}
