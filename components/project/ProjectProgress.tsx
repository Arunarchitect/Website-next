"use client";
// components/project/ProjectProgress.tsx
// The project's % complete: a figure staff set, with suggestions from
// deliverables done and fee stages billed. Used to project hourly costs to
// completion (estimated total = cost so far ÷ % complete).
// Shared by the project dashboard and Billing.
//
// API: /api/v2/projectmoney/<project>/progress/
import { useCallback, useEffect, useId, useState } from "react";
import { call } from "@/app/bills/billsApi";
import { C } from "@/app/feecalc/feeCalcTypes";
import { Btn, Msg, Skeleton, errText, input } from "@/app/bills/ui";

/** fired on window after the figure changes */
export const PROGRESS_CHANGED = "project-progress-changed";

export interface ProgressInfo {
  percent_complete: number | null;
  note: string;
  updated_at: string | null;
  updated_by: string;
  suggestions: {
    deliverables: { done: number; total: number; percent: number | null };
    stages: { done: number; total: number; percent: number } | null;
  };
  /** the figure set, else the deliverables suggestion */
  effective: number | null;
  source: "manual" | "deliverables" | null;
  can_edit: boolean;
}

export const fetchProgress = (projectId: number) =>
  call<ProgressInfo>(`/api/v2/projectmoney/${projectId}/progress/`);

const pctText = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;

export default function ProjectProgress({ projectId, title = "Progress", embedded = false }: {
  projectId: number;
  title?: string;
  embedded?: boolean;
}) {
  const id = `pp${useId().replace(/:/g, "")}`;
  const [info, setInfo] = useState<ProgressInfo | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    setErr(null);
    return fetchProgress(projectId).then(setInfo).catch((e) => setErr(errText(e)));
  }, [projectId]);
  useEffect(() => { setInfo(null); setEditing(false); load(); }, [load]);

  function startEdit() {
    if (!info) return;
    setValue(info.percent_complete !== null ? String(info.percent_complete) : info.effective !== null ? String(Math.round(info.effective)) : "");
    setNote(info.note ?? "");
    setEditing(true);
  }

  async function save(pct: string | null) {
    setBusy(true); setErr(null);
    try {
      const out = await call<ProgressInfo>(`/api/v2/projectmoney/${projectId}/progress/`, {
        method: "POST", body: JSON.stringify({ percent_complete: pct, note }),
      });
      setInfo(out); setEditing(false);
      window.dispatchEvent(new CustomEvent(PROGRESS_CHANGED, { detail: { projectId } }));
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  const d = info?.suggestions.deliverables;
  const s = info?.suggestions.stages;
  const eff = info?.effective ?? null;
  const shown = editing && value !== "" ? Math.min(100, Math.max(0, Number(value))) : eff;

  const chip = (label: string, v: number) => (
    <button key={label} type="button" onClick={() => setValue(String(Math.round(v * 10) / 10))}
      style={{ fontSize: 11.5, color: C.teal, background: C.tealBg, border: `1px solid ${C.tealBd}`, borderRadius: 5, padding: "1px 7px", cursor: "pointer" }}>
      {label}
    </button>
  );

  const body = (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.t1 }}>{title}</div>
        {info?.can_edit && !editing && <Btn onClick={startEdit}>{info.percent_complete !== null ? "Change" : "Set % complete"}</Btn>}
      </div>

      {!info && !err && <Skeleton h={28} r={8} />}
      {err && <Msg>{err}</Msg>}

      {info && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div aria-label={`${pctText(shown)} complete`} style={{ flex: 1, height: 8, background: C.border, borderRadius: 99, overflow: "hidden" }}>
              <div style={{ width: `${shown ?? 0}%`, height: 8, background: info.source === "manual" || editing ? C.amber : C.t4, borderRadius: 99, transition: "width .2s" }} />
            </div>
            <strong style={{ fontSize: 15, color: C.t1, minWidth: 52, textAlign: "right" }}>{pctText(shown)}</strong>
          </div>
          {!editing && (
            <div style={{ fontSize: 12, color: C.t4 }}>
              {info.source === "manual"
                ? <>Set{info.updated_by ? ` by ${info.updated_by}` : ""}{info.updated_at ? ` on ${info.updated_at.slice(0, 10)}` : ""}{info.note ? ` — ${info.note}` : ""}</>
                : info.source === "deliverables"
                  ? <>Not set — using deliverables done ({d?.done}/{d?.total}). Set it for a better estimate.</>
                  : <>Not set, and the project has no deliverables to suggest from.</>}
            </div>
          )}

          {editing && (
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 9, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <input id={`${id}-range`} aria-label="% complete" type="range" min="0" max="100" step="1"
                  value={value === "" ? 0 : value} onChange={(e) => setValue(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
                <input id={`${id}-num`} aria-label="% complete (number)" name="percent_complete" type="number" min="0" max="100" step="any"
                  value={value} onChange={(e) => setValue(e.target.value)} style={{ ...input, width: 90 }} />
                <span style={{ fontSize: 13, color: C.t3 }}>%</span>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: 12, color: C.t3 }}>
                Suggestions:
                {d?.percent !== null && d?.percent !== undefined && chip(`Deliverables ${d.done}/${d.total} = ${pctText(d.percent)}`, d.percent)}
                {s && chip(`Fee stages billed ${s.done}/${s.total} = ${pctText(s.percent)}`, s.percent)}
                {(d?.percent === null || d?.percent === undefined) && !s && <span style={{ color: C.t4 }}>none yet</span>}
              </div>
              <input aria-label="Note" name="note" autoComplete="off" placeholder="Note (optional), e.g. working drawings half done"
                value={note} onChange={(e) => setNote(e.target.value)} style={input} />
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Btn kind="primary" disabled={busy || value === "" || Number(value) < 0 || Number(value) > 100} onClick={() => save(value)}>
                  {busy ? "Saving…" : "Save"}
                </Btn>
                <Btn disabled={busy} onClick={() => setEditing(false)}>Cancel</Btn>
                {info.percent_complete !== null && (
                  <Btn kind="danger" disabled={busy} onClick={() => save(null)}>Clear (use deliverables)</Btn>
                )}
              </div>
            </div>
          )}
        </>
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
