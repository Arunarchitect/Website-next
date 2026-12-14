// IfcOpenShell-style labels: {{type.Name}}, {{storey.Name}}, {{Pset.Prop}}, ``upper({{Name}})``
import { argsOf, list, ref } from "./drawing";
import type { Model } from "./drawing";

export const str = (s?: string) =>
  s?.startsWith("'")
    ? s
        .slice(1, -1)
        .replace(/''/g, "'")
        .replace(/\\X2\\([0-9A-F]+)\\X0\\/g, (_, h: string) =>
          String.fromCharCode(...(h.match(/.{4}/g) ?? []).map((c) => parseInt(c, 16))),
        )
        .replace(/\\X\\([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    : "";

const scalar = (v = "") => {
  const inner = v.match(/^[A-Z0-9]+\(([\s\S]*)\)$/)?.[1] ?? v;
  if (inner === "$") return "";
  return inner.startsWith("'") ? str(inner) : inner.replace(/^\.|\.$/g, "");
};

const ATTR: Record<string, number> = { Name: 2, Description: 3, ObjectType: 4, Tag: 7, LongName: 7 };
const SPATIAL: Record<string, string> = { storey: "IFCBUILDINGSTOREY", building: "IFCBUILDING", site: "IFCSITE", space: "IFCSPACE" };

export function createSelector(model: Model) {
  const typeOf = new Map<number, number>();
  const psets = new Map<number, number[]>();
  const parent = new Map<number, number>();
  const material = new Map<number, number>();
  model.ents.forEach((e, id) => {
    if (!e.type.startsWith("IFCREL")) return;
    const g = argsOf(model, id);
    const each = (i: number, fn: (n: number) => void) => list(g[i]).forEach((m) => fn(ref(m)));
    if (e.type === "IFCRELDEFINESBYTYPE") each(4, (m) => typeOf.set(m, ref(g[5])));
    else if (e.type === "IFCRELDEFINESBYPROPERTIES") each(4, (m) => psets.set(m, [...(psets.get(m) ?? []), ref(g[5])]));
    else if (e.type === "IFCRELCONTAINEDINSPATIALSTRUCTURE") each(4, (m) => parent.set(m, ref(g[5])));
    else if (e.type === "IFCRELAGGREGATES") each(5, (m) => parent.set(m, ref(g[4])));
    else if (e.type === "IFCRELASSOCIATESMATERIAL") each(4, (m) => material.set(m, ref(g[5])));
  });

  const materialName = (id: number): string => {
    const type = model.ents.get(id)?.type;
    const a = argsOf(model, id);
    if (type === "IFCMATERIALLAYERSETUSAGE" || type === "IFCMATERIALPROFILESETUSAGE") return materialName(ref(a[0]));
    return str(a[type === "IFCMATERIALLAYERSET" ? 1 : 0]);
  };

  const property = (id: number, set: string, name: string) => {
    const t = typeOf.get(id);
    const inherited = t ? argsOf(model, t)[5] : "";
    for (const pid of [...(psets.get(id) ?? []), ...(inherited?.startsWith("(") ? list(inherited).map(ref) : [])]) {
      const pset = argsOf(model, pid);
      if (str(pset[2]) !== set) continue;
      const quantity = model.ents.get(pid)?.type === "IFCELEMENTQUANTITY";
      for (const item of list(pset[quantity ? 5 : 4] ?? "()")) {
        const prop = argsOf(model, ref(item));
        if (str(prop[0]) === name) return scalar(prop[quantity ? 3 : 2]);
      }
    }
    return "";
  };

  const get = (id: number, path: string[]): string => {
    const [key, ...rest] = path;
    const go = (next?: number) => (next === undefined ? "" : get(next, rest.length ? rest : ["Name"]));
    if (key === "type") return go(typeOf.get(id));
    if (key === "container" || key === "parent") return go(parent.get(id));
    if (key in SPATIAL) {
      let at = parent.get(id);
      while (at !== undefined && model.ents.get(at)?.type !== SPATIAL[key]) at = parent.get(at);
      return go(at);
    }
    if (key === "material" || key === "mat") {
      const m = material.get(id) ?? material.get(typeOf.get(id) ?? -1);
      return m === undefined ? "" : materialName(m);
    }
    if (key === "id") return String(id);
    if (key === "class") return model.ents.get(id)?.type ?? "";
    if (key === "predefined_type") return scalar(argsOf(model, id).filter((v) => /^\.\w+\.$/.test(v)).pop());
    if (rest.length) return property(id, key, rest.join("."));
    if (!(key in ATTR)) return "";
    const value = str(argsOf(model, id)[ATTR[key]]);
    const t = typeOf.get(id);
    return value || (key === "Tag" && t ? str(argsOf(model, t)[7]) : "");
  };

  return {
    typeOf,
    fill(id: number, text: string) {
      const value = (q: string) => get(id, q.trim().split(".").map((s) => s.replace(/^"|"$/g, "")));
      return text
        .replace(/`+([^`]+)`+/g, (_, expr: string) =>
          evaluate(expr.replace(/\{\{(.*?)\}\}/g, (_m, q: string) => JSON.stringify(value(q)))),
        )
        .replace(/\{\{(.*?)\}\}/g, (_, q: string) => value(q));
    },
  };
}

// Small formula evaluator for the formatting functions.
function evaluate(source: string): string {
  const tokens = source.match(/"(?:\\.|[^"\\])*"|\d+(?:\.\d+)?|\w+|[()+\-*/,]/g) ?? [];
  let i = 0;
  const primary = (): string => {
    const t = tokens[i++] ?? "";
    if (t.startsWith('"')) return JSON.parse(t) as string;
    if (t === "-") return String(-Number(primary()));
    if (t === "(") {
      const v = sum();
      i++;
      return v;
    }
    if (tokens[i] !== "(") return t;
    i++;
    const args: string[] = [];
    while (i < tokens.length && tokens[i] !== ")") {
      args.push(sum());
      if (tokens[i] === ",") i++;
    }
    i++;
    return call(t, args);
  };
  const product = (): string => {
    let v = primary();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++];
      const n = Number(primary());
      v = String(op === "*" ? Number(v) * n : Number(v) / n);
    }
    return v;
  };
  const sum = (): string => {
    let v = product();
    while (tokens[i] === "+" || tokens[i] === "-") {
      const op = tokens[i++];
      const n = Number(product());
      v = String(op === "+" ? Number(v) + n : Number(v) - n);
    }
    return v;
  };
  return sum();
}

function call(name: string, a: string[]): string {
  const n = Number(a[0]);
  const step = (x: number, p: number) => Math.round(x / p) * p;
  if (name === "upper") return a[0].toUpperCase();
  if (name === "lower") return a[0].toLowerCase();
  if (name === "title") return a[0].toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  if (name === "concat") return a.join("");
  if (name === "int") return String(Math.trunc(n));
  if (name === "round") return String(Number(step(n, Number(a[1])).toFixed(6)));
  if (name === "metric_length") return step(n, Number(a[1])).toFixed(Number(a[2]));
  if (name === "number") {
    const [whole, part] = String(n).split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, a[2] ?? ",");
    return part ? `${grouped}${a[1] ?? "."}${part}` : grouped;
  }
  if (name === "imperial_length") {
    const precision = Number(a[1]) || 1;
    const inches = Math.round(Math.abs(n) * (a[2] === "inch" ? 1 : 12) * precision) / precision;
    const feet = a[3] === "inch" ? 0 : Math.floor(inches / 12);
    const rest = inches - feet * 12;
    const whole = Math.floor(rest);
    let num = Math.round((rest - whole) * precision);
    let den = precision;
    while (num && num % 2 === 0 && den % 2 === 0) [num, den] = [num / 2, den / 2];
    const inch = `${whole}${num ? ` ${num}/${den}` : ""}"`;
    const sign = n < 0 ? "-" : "";
    if (a[3] === "inch") return sign + inch;
    return sign + (rest === 0 && a[4] !== "false" ? `${feet}'` : `${feet}' - ${inch}`);
  }
  return a.join(", ");
}