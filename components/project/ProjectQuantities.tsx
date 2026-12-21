"use client";
// components/project/ProjectQuantities.tsx
// A project's measurable scope — built-up area, site area, … — with an optional
// rate per unit (quantity × rate = project value). One row is "primary": that's
// the one fee calculations use. Shared by the project dashboard and Billing.
//
// API: /api/v2/projectmoney/<project>/quantities/  and  …/units/
import { useCallback, useEffect, useId, useState } from "react";
import { call } from "@/app/bills/billsApi";
import { C } from "@/app/feecalc/feeCalcTypes";
import { Btn, Field, Msg, Skeleton, errText, input, money } from "@/app/bills/ui";

/** fired on window after any change, so other panels (e.g. Compare fee methods) can reload */
export const QUANTITIES_CHANGED = "project-quantities-changed";

export interface UnitType { id: number; name: string; symbol: string }
export interface ProjectQuantity {
  id: number;
  unit_type: UnitType;
  label: string;
  quantity: string;
  rate_per_unit: string | null;
  currency: string;
  is_primary: boolean;
  total_project_value: number | null;
  remarks: string | null;
}
interface ListOut { can_edit: boolean; quantities: ProjectQuantity[] }

const base = (projectId: number) => `/api/v2/projectmoney/${projectId}`;
const num = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? "" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 });

interface Draft { unit_type: string; label: string; quantity: string; rate_per_unit: string; currency: string; is_primary: boolean }
const emptyDraft = (units: UnitType[]): Draft => ({
  unit_type: units[0] ? String(units[0].id) : "", label: "", quantity: "", rate_per_unit: "", currency: "INR", is_primary: false,
});
const toDraft = (q: ProjectQuantity): Draft => ({
  unit_type: String(q.unit_type.id), label: q.label ?? "", quantity: String(Number(q.quantity)),
  rate_per_unit: q.rate_per_unit ? String(Number(q.rate_per_unit)) : "", currency: q.currency || "INR", is_primary: q.is_primary,
});

function QuantityForm({ projectId, units, setUnits, initial, submitLabel, onSubmit, onCancel, busy }: {
  projectId: number; units: UnitType[]; setUnits: (u: UnitType[]) => void;
  initial: Draft; submitLabel: string; busy: boolean;
  onSubmit: (d: Draft) => void; onCancel: () => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [newUnit, setNewUnit] = useState(units.length === 0);
  const [uName, setUName] = useState("");
  const [uSym, setUSym] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const id = `pq${useId().replace(/:/g, "")}`;
  const set = (k: keyof Draft, v: string | boolean) => setD((s) => ({ ...s, [k]: v }));

  async function addUnit() {
    setErr(null);
    try {
      const u = await call<UnitType>(`${base(projectId)}/units/`, {
        method: "POST", body: JSON.stringify({ name: uName.trim(), symbol: uSym.trim() }),
      });
      const next = [...units.filter((x) => x.id !== u.id), u];
      setUnits(next);
      set("unit_type", String(u.id));
      setNewUnit(false); setUName(""); setUSym("");
    } catch (e) { setErr(errText(e)); }
  }

  const value = Number(d.quantity) && Number(d.rate_per_unit) ? Number(d.quantity) * Number(d.rate_per_unit) : null;

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 9, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
        <Field label="Label" htmlFor={`${id}-label`}>
          <input id={`${id}-label`} name="label" autoComplete="off" placeholder="Built-up area" value={d.label}
            onChange={(e) => set("label", e.target.value)} style={input} />
        </Field>
        <Field label="Quantity" htmlFor={`${id}-qty`}>
          <input id={`${id}-qty`} name="quantity" type="number" min="0" step="any" value={d.quantity}
            onChange={(e) => set("quantity", e.target.value)} style={input} />
        </Field>
        <Field label="Unit" htmlFor={`${id}-unit`}>
          {newUnit ? (
            <div style={{ display: "flex", gap: 6 }}>
              <input id={`${id}-unit`} name="unit_name" placeholder="Square feet" value={uName}
                onChange={(e) => setUName(e.target.value)} style={{ ...input, flex: 2 }} aria-label="New unit name" />
              <input name="unit_symbol" placeholder="sq.ft" value={uSym}
                onChange={(e) => setUSym(e.target.value)} style={{ ...input, flex: 1 }} aria-label="New unit symbol" />
            </div>
          ) : (
            <select id={`${id}-unit`} name="unit_type" value={d.unit_type}
              onChange={(e) => (e.target.value === "__new" ? setNewUnit(true) : set("unit_type", e.target.value))} style={input}>
              {units.map((u) => <option key={u.id} value={u.id}>{u.symbol} — {u.name}</option>)}
              <option value="__new">+ New unit…</option>
            </select>
          )}
        </Field>
        <Field label="Rate per unit (optional)" htmlFor={`${id}-rate`}>
          <input id={`${id}-rate`} name="rate_per_unit" type="number" min="0" step="any" value={d.rate_per_unit}
            onChange={(e) => set("rate_per_unit", e.target.value)} style={input} />
        </Field>
      </div>
      {newUnit && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <Btn kind="primary" disabled={!uName.trim() || !uSym.trim()} onClick={addUnit}>Add unit</Btn>
          {units.length > 0 && <Btn onClick={() => setNewUnit(false)}>Pick an existing unit</Btn>}
          <span style={{ fontSize: 12, color: C.t4 }}>Units are shared across the organisation.</span>
        </div>
      )}
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
        <label><input type="checkbox" name="is_primary" checked={d.is_primary}
          onChange={(e) => set("is_primary", e.target.checked)} /> Primary (used for fee calculations)</label>
        {value !== null && <span style={{ color: C.t3 }}>Project value: <strong style={{ color: C.t1 }}>{money(value, d.currency)}</strong></span>}
      </div>
      {err && <Msg>{err}</Msg>}
      <div style={{ display: "flex", gap: 8 }}>
        <Btn kind="primary" disabled={busy || newUnit || !d.unit_type || !(Number(d.quantity) > 0)} onClick={() => onSubmit(d)}>
          {busy ? "Saving…" : submitLabel}
        </Btn>
        <Btn disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  );
}

export default function ProjectQuantities({ projectId, title = "Project quantities", embedded = false }: {
  projectId: number;
  title?: string;
  /** true = no outer card border (when placed inside another panel) */
  embedded?: boolean;
}) {
  const [data, setData] = useState<ListOut | null>(null);
  const [units, setUnits] = useState<UnitType[]>([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    setErr(null);
    return Promise.all([
      call<ListOut>(`${base(projectId)}/quantities/`),
      call<UnitType[]>(`${base(projectId)}/units/`).catch(() => [] as UnitType[]),
    ]).then(([q, u]) => { setData(q); setUnits(u); }).catch((e) => setErr(errText(e)));
  }, [projectId]);

  useEffect(() => { setData(null); setAdding(false); setEditing(null); load(); }, [load]);

  async function save(path: string, method: string, body?: object) {
    setBusy(true); setErr(null);
    try {
      const out = await call<ListOut>(path, { method, body: body ? JSON.stringify(body) : undefined });
      setData(out); setAdding(false); setEditing(null);
      window.dispatchEvent(new CustomEvent(QUANTITIES_CHANGED, { detail: { projectId } }));
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  const payload = (d: Draft) => ({
    unit_type: Number(d.unit_type), label: d.label.trim(), quantity: d.quantity,
    rate_per_unit: d.rate_per_unit === "" ? null : d.rate_per_unit, currency: d.currency, is_primary: d.is_primary,
  });

  const rows = data?.quantities ?? [];
  const canEdit = !!data?.can_edit;

  const body = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.t1 }}>{title}</div>
        {canEdit && !adding && (
          <Btn onClick={() => { setAdding(true); setEditing(null); }}>+ Add</Btn>
        )}
      </div>

      {!data && !err && <Skeleton h={40} r={8} />}
      {err && <Msg>{err}</Msg>}

      {data && rows.length === 0 && !adding && (
        <div style={{ fontSize: 13, color: C.t4 }}>
          No area or quantity recorded for this project yet.{canEdit ? " Add the built-up area so fee calculations can use it." : ""}
        </div>
      )}

      {rows.map((q) => editing === q.id ? (
        <QuantityForm key={q.id} projectId={projectId} units={units} setUnits={setUnits}
          initial={toDraft(q)} submitLabel="Save" busy={busy}
          onCancel={() => setEditing(null)}
          onSubmit={(d) => save(`${base(projectId)}/quantities/${q.id}/`, "PATCH", payload(d))} />
      ) : (
        <div key={q.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", borderTop: `1px solid ${C.border}`, padding: "8px 0" }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: C.t1 }}>{num(q.quantity)} {q.unit_type.symbol}</span>
          <span style={{ fontSize: 13, color: C.t2 }}>{q.label || q.unit_type.name}</span>
          {q.is_primary && (
            <span style={{ fontSize: 11, fontWeight: 700, color: C.amber, background: C.amberBg, borderRadius: 5, padding: "2px 7px" }}>primary</span>
          )}
          {q.rate_per_unit && (
            <span style={{ fontSize: 12.5, color: C.t3 }}>
              × {money(q.rate_per_unit, q.currency)} = <strong style={{ color: C.t1 }}>{money(q.total_project_value, q.currency)}</strong>
            </span>
          )}
          <span style={{ flex: 1 }} />
          {canEdit && (
            <>
              {!q.is_primary && <Btn disabled={busy} onClick={() => save(`${base(projectId)}/quantities/${q.id}/`, "PATCH", { is_primary: true })}>Make primary</Btn>}
              <Btn disabled={busy} onClick={() => { setEditing(q.id); setAdding(false); }}>Edit</Btn>
              <Btn kind="danger" disabled={busy} onClick={() => {
                if (window.confirm(`Delete "${q.label || q.unit_type.name}" (${num(q.quantity)} ${q.unit_type.symbol})?`)) {
                  save(`${base(projectId)}/quantities/${q.id}/`, "DELETE");
                }
              }}>Delete</Btn>
            </>
          )}
        </div>
      ))}

      {adding && (
        <QuantityForm projectId={projectId} units={units} setUnits={setUnits}
          initial={{ ...emptyDraft(units), is_primary: rows.length === 0 }} submitLabel="Add quantity" busy={busy}
          onCancel={() => setAdding(false)}
          onSubmit={(d) => save(`${base(projectId)}/quantities/`, "POST", payload(d))} />
      )}
    </div>
  );

  if (embedded) return body;
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 18px" }}>
      {body}
    </div>
  );
}
