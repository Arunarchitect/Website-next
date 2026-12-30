"use client";
// app/bills/HourlyPeople.tsx — per-person hourly costing inside "Compare fee methods":
// edit a person's billing rate, and add manual hours for someone.
import { useEffect, useState } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { fetchDeliverableRows, type DeliverableRowData } from "@/app/new/manager_api";
import { Btn, Msg, errText, input, money } from "./ui";

export interface HourlyPerson {
  user_id: number; name: string; hours: number; rate: string; rate_varies: boolean;
  uses_default_rate: boolean; cost: string; first_date?: string | null;
}
export interface HourlyBreakdown {
  logged_hours: number; logged_cost: string; hours: number; blended_rate: string; default_rate: string;
  no_logs: boolean; non_member_hours: number; people: HourlyPerson[];
}

const fmtH = (h: number) => `${h.toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;
const today = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};
const cell: React.CSSProperties = { padding: "5px 8px" };
const right: React.CSSProperties = { ...cell, textAlign: "right" };
const link: React.CSSProperties = {
  fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0,
};

export default function HourlyPeople({ h, currency, calcId, templateId, projectId, orgId, canEdit, onChanged }: {
  h: HourlyBreakdown; currency: string; calcId: number; templateId: number;
  projectId?: number; orgId: number; canEdit: boolean;
  /** "rate" → re-price; "hours" → hours changed, reload them first */
  onChanged: (what: "rate" | "hours") => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const [rate, setRate] = useState("");
  const [scope, setScope] = useState<"project" | "template">("project");
  const [adding, setAdding] = useState(false);
  const [members, setMembers] = useState<{ id: number; name: string }[]>([]);
  const [who, setWho] = useState("");
  const [date, setDate] = useState(today());
  const [endDate, setEndDate] = useState("");
  const [hrs, setHrs] = useState("");
  const [remarks, setRemarks] = useState("");
  const [deliverables, setDeliverables] = useState<DeliverableRowData[]>([]);
  const [deliverable, setDeliverable] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // people for "add manual hours": everyone who logged here + the organisation's members
  useEffect(() => {
    if (!adding) return;
    const base = h.people.map((p) => ({ id: p.user_id, name: p.name }));
    setMembers(base);
    api.fetchSignatories(orgId)
      .then((l) => {
        const seen = new Set(base.map((m) => m.id));
        setMembers([...base, ...l.filter((u) => !seen.has(u.id)).map((u) => ({ id: u.id, name: u.name }))]);
      })
      .catch(() => {});
  }, [adding, orgId, h.people]);

  useEffect(() => {
    if (!adding || !projectId) return;
    fetchDeliverableRows(projectId).then(setDeliverables).catch(() => setDeliverables([]));
  }, [adding, projectId]);

  async function run(fn: () => Promise<unknown>, after: () => void) {
    setBusy(true); setErr(null);
    try { await fn(); after(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  function startEdit(p: HourlyPerson) {
    setEditing(p.user_id);
    setRate(p.uses_default_rate ? "" : String(Number(p.rate)));
    setScope("project");
    setAdding(false);
  }

  const saveRate = (p: HourlyPerson) => run(
    () => api.call(`/api/feecalc/project-calculations/${calcId}/member-rate/`, {
      method: "POST",
      body: JSON.stringify({ fee_template: templateId, user: p.user_id, rate_per_hour: rate, scope }),
    }),
    () => { setEditing(null); onChanged("rate"); },
  );

  const saveHours = () => run(
    () => api.call(`/api/v2/projectmoney/${projectId}/manual-hours/`, {
      method: "POST",
      body: JSON.stringify({ user_id: Number(who), start_date: date, end_date: endDate || null, hours: hrs, remarks, deliverable_id: deliverable ? Number(deliverable) : null }),
    }),
    () => { setAdding(false); setHrs(""); setRemarks(""); setEndDate(""); setDeliverable(""); onChanged("hours"); },
  );

  return (
    <div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, background: C.surface, borderRadius: 8 }}>
        <thead><tr style={{ color: C.t3, textAlign: "left" }}>
          <th style={cell}>Person</th>
          <th style={{ ...right }}>Logged</th>
          <th style={{ ...right }}>Rate</th>
          <th style={{ ...right }}>Cost</th>
          {canEdit && <th style={cell} />}
        </tr></thead>
        <tbody>
          {h.people.map((p) => (
            <tr key={p.user_id} style={{ borderTop: `1px solid ${C.border}`, color: C.t2, verticalAlign: "top" }}>
              <td style={cell}>
                {p.name}
                {p.uses_default_rate && (
                  <span title="No member billing rate on this template for some or all of these hours — the template's default rate was used"
                    style={{ marginLeft: 6, fontSize: 11, color: C.amber }}>default rate</span>
                )}
              </td>
              <td style={right}>{fmtH(p.hours)}</td>
              <td style={right}>
                {editing === p.user_id ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                    <input aria-label={`Rate per hour for ${p.name}`} name="rate_per_hour" type="number" min="0" step="any"
                      autoFocus value={rate} onChange={(e) => setRate(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && Number(rate) > 0) saveRate(p); if (e.key === "Escape") setEditing(null); }}
                      placeholder="₹ / hour" style={{ ...input, width: 120, padding: "5px 8px", fontSize: 13 }} />
                    <select aria-label="Applies to" name="scope" value={scope}
                      onChange={(e) => setScope(e.target.value as "project" | "template")}
                      style={{ ...input, width: 210, padding: "5px 8px", fontSize: 12.5 }}>
                      <option value="project">This project only</option>
                      <option value="template">All projects on this template</option>
                    </select>
                    <div style={{ fontSize: 11, color: C.t4 }}>
                      From {p.first_date ?? "today"} (their first logged day here)
                    </div>
                  </div>
                ) : (
                  <>{money(p.rate, currency)}/h{p.rate_varies && <span title="Rate changed during the project — this is the average for this person"> *</span>}</>
                )}
              </td>
              <td style={{ ...right, fontWeight: 600 }}>{money(p.cost, currency)}</td>
              {canEdit && (
                <td style={{ ...cell, whiteSpace: "nowrap" }}>
                  {editing === p.user_id ? (
                    <div style={{ display: "flex", gap: 6 }}>
                      <Btn kind="primary" disabled={busy || !(Number(rate) > 0)} onClick={() => saveRate(p)}>{busy ? "Saving…" : "Save"}</Btn>
                      <Btn disabled={busy} onClick={() => setEditing(null)}>Cancel</Btn>
                    </div>
                  ) : (
                    <button type="button" style={link} onClick={() => startEdit(p)}>Edit rate</button>
                  )}
                </td>
              )}
            </tr>
          ))}
          <tr style={{ borderTop: `1px solid ${C.borderMd}`, color: C.t1, fontWeight: 700 }}>
            <td style={cell}>Logged total</td>
            <td style={right}>{fmtH(h.logged_hours)}</td>
            <td style={right}>{money(h.blended_rate, currency)}/h</td>
            <td style={right}>{money(h.logged_cost, currency)}</td>
            {canEdit && <td style={cell} />}
          </tr>
        </tbody>
      </table>

      {canEdit && projectId && !adding && (
        <div style={{ marginTop: 8 }}>
          <button type="button" style={link} onClick={() => { setAdding(true); setEditing(null); }}>+ Add manual hours</button>
        </div>
      )}
      {canEdit && projectId && adding && (
        <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10 }}>
          <label style={{ fontSize: 12, color: C.t3, fontWeight: 600 }}>Person
            <select name="user_id" value={who} onChange={(e) => setWho(e.target.value)}
              style={{ ...input, width: 200, display: "block", marginTop: 3, padding: "6px 8px", fontSize: 13 }}>
              <option value="">Select…</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, color: C.t3, fontWeight: 600 }}>Deliverable
            <select name="deliverable_id" value={deliverable} onChange={(e) => setDeliverable(e.target.value)}
              style={{ ...input, width: 240, display: "block", marginTop: 3, padding: "6px 8px", fontSize: 13 }}>
              <option value="">Not decided yet</option>
              {deliverables.map((d) => (
                <option key={d.id} value={d.id}>Stage {d.stage} · {d.name}{d.is_internal ? " (internal)" : ""}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12, color: C.t3, fontWeight: 600 }}>{endDate ? "From" : "Date"}
            <input name="start_date" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)}
              style={{ ...input, width: 150, display: "block", marginTop: 3, padding: "6px 8px", fontSize: 13 }} />
          </label>
          <label style={{ fontSize: 12, color: C.t3, fontWeight: 600 }}>To (optional)
            <input name="end_date" type="date" value={endDate} min={date} max={today()} onChange={(e) => setEndDate(e.target.value)}
              style={{ ...input, width: 150, display: "block", marginTop: 3, padding: "6px 8px", fontSize: 13 }} />
          </label>
          <label style={{ fontSize: 12, color: C.t3, fontWeight: 600 }}>{endDate ? "Total hours" : "Hours"}
            <input name="hours" type="number" min="0" step="any" value={hrs} onChange={(e) => setHrs(e.target.value)}
              style={{ ...input, width: 90, display: "block", marginTop: 3, padding: "6px 8px", fontSize: 13 }} />
          </label>
          <label style={{ fontSize: 12, color: C.t3, fontWeight: 600, flex: 1, minWidth: 160 }}>Remarks (optional)
            <input name="remarks" autoComplete="off" value={remarks} onChange={(e) => setRemarks(e.target.value)}
              style={{ ...input, display: "block", marginTop: 3, padding: "6px 8px", fontSize: 13 }} />
          </label>
          <Btn kind="primary" disabled={busy || !who || !(Number(hrs) > 0) || !date} onClick={saveHours}>{busy ? "Saving…" : "Add hours"}</Btn>
          <Btn disabled={busy} onClick={() => setAdding(false)}>Cancel</Btn>
        </div>
      )}
      {err && <div style={{ marginTop: 8 }}><Msg>{err}</Msg></div>}
    </div>
  );
}
