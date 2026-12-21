"use client";
// Side-by-side comparison of every active fee template, then "Use this" to switch.
import { Fragment, useEffect, useState } from "react";
import * as api from "./billsApi";
import HourlyPeople, { type HourlyBreakdown } from "./HourlyPeople";
import { downloadFeeQuote } from "./feeQuotePdf";
import { QUANTITIES_CHANGED } from "@/components/project/ProjectQuantities";
import { PROGRESS_CHANGED, fetchProgress, type ProgressInfo } from "@/components/project/ProjectProgress";
import { C } from "../feecalc/feeCalcTypes";
import { Btn, Card, Field, Msg, errText, input, money } from "./ui";

const TYPE_LABEL: Record<api.BillingType, string> = {
  quantity_rate: "Quantity × rate", percentage: "% of project value", hourly: "Hourly",
};
const INPUT_LABEL: Record<api.BillingType, string> = {
  quantity_rate: "Area / quantity", percentage: "Project value", hourly: "Estimated hours",
};
const TYPES: api.BillingType[] = ["quantity_rate", "percentage", "hourly"];

// what the project already records (GET project-calculations/{id}/compare-inputs/)
interface CompareInputs {
  project?: number;
  project_name?: string;
  client_name?: string;
  location?: string;
  organisation_name?: string;
  quantities: {
    id: number; label: string; quantity: string; unit: string;
    rate_per_unit: string | null; project_value: string | null; currency: string; is_primary: boolean;
  }[];
  hours: {
    total: number; worklog: number; manual: number; non_member_hours: number;
    people: { user_id: number; name: string; worklog_hours: number; finalised_hours: number; manual_hours: number; total_hours: number }[];
  };
}
type Preview = api.FeePreview & { hourly?: HourlyBreakdown; quantity?: string | number; can_edit?: boolean };

const fmtPct = (v: number) => `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;

// cumulative stage boundary nearest to the % complete (ties → the lower one), e.g. 25% → up to Stage 1 at 20%
function nearestStage(stages: { stage_name: string; fee_percentage: string | number }[], pct: number) {
  let cum = 0;
  let best: { label: string; cum: number } | null = null;
  for (const s of stages) {
    cum += Number(s.fee_percentage);
    if (!best || Math.abs(cum - pct) < Math.abs(best.cum - pct)) best = { label: `up to ${s.stage_name}`, cum };
  }
  if (!best || Math.abs(pct) < Math.abs(best.cum - pct)) return null; // nearer to nothing billed yet
  return best;
}

const fmtNum = (v: string | number) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const fmtH = (h: number) => `${h.toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;

// false for templates with no stages (total 0) or a split other than 100%
const isComplete = (t: api.FeeTemplate) => Math.abs(Number(t.total_stage_percentage) - 100) < 0.005;

export default function CompareMethods({ orgId, calcId, currentTemplateId, currentType, currentQuantity,
  currentDiscount, savedDiscount, savedFinalFee, onApplied }: {
  orgId: number; calcId: number; currentTemplateId: number;
  /** billing type of the template in the fee form — undefined until templates have loaded */
  currentType?: api.BillingType;
  /** the fee form's current values (may be unsaved) */
  currentQuantity: string | number; currentDiscount: string | number;
  /** the discount and final fee saved on the fee */
  savedDiscount?: string | number;
  savedFinalFee?: string | number;
  currency: string;
  onApplied: () => void;
}) {
  const [open, setOpen] = useState(false);
  // one quantity per billing type, because "quantity" means a different thing for each
  const [qty, setQty] = useState<Record<api.BillingType, string>>({ quantity_rate: "", percentage: "", hourly: "" });
  const [disc, setDisc] = useState(String(Number(currentDiscount) || 0));
  const [ranKey, setRanKey] = useState<string | null>(null);
  const [autoRan, setAutoRan] = useState(false);

  useEffect(() => { setDisc(String(Number(currentDiscount) || 0)); }, [currentDiscount]);
  const [rows, setRows] = useState<{ t: api.FeeTemplate; p: Preview | null; err?: string }[]>([]);
  const [openRates, setOpenRates] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [highFirst, setHighFirst] = useState(true);
  const [inputs, setInputs] = useState<CompareInputs | null>(null);
  const [showPeople, setShowPeople] = useState(false);

  // boxes you've typed in (or picked a value for) — never overwritten automatically
  const [touched, setTouched] = useState<Record<api.BillingType, boolean>>({ quantity_rate: false, percentage: false, hourly: false });
  const [autoFilled, setAutoFilled] = useState(false);
  const setManual = (k: api.BillingType, v: string) => {
    setTouched((t) => ({ ...t, [k]: true }));
    setQty((s) => ({ ...s, [k]: v }));
  };

  // load the project's recorded area / value / logged hours (again after quantities change)
  useEffect(() => {
    if (!open || inputs) return;
    api.call<CompareInputs>(`/api/feecalc/project-calculations/${calcId}/compare-inputs/`)
      .then(setInputs)
      .catch(() => setInputs({ quantities: [], hours: { total: 0, worklog: 0, manual: 0, non_member_hours: 0, people: [] } }));
  }, [open, inputs, calcId]);

  // % complete → projected totals for hourly
  const [progress, setProgress] = useState<ProgressInfo | null>(null);
  const [progressReady, setProgressReady] = useState(false);
  const projectId = inputs?.project;
  useEffect(() => {
    if (!projectId) return;
    const load = () => {
      fetchProgress(projectId).then(setProgress).catch(() => setProgress(null)).finally(() => setProgressReady(true));
    };
    load();
    window.addEventListener(PROGRESS_CHANGED, load);
    return () => window.removeEventListener(PROGRESS_CHANGED, load);
  }, [projectId]);
  const pct = progress?.effective && progress.effective > 0 ? progress.effective : null;
  const projected = (hours: number, cost?: number) =>
    pct ? { hours: hours / (pct / 100), cost: cost !== undefined ? cost / (pct / 100) : undefined } : null;
  const pctLabel = pct
    ? `${pct.toLocaleString("en-IN", { maximumFractionDigits: 1 })}% complete${progress?.source === "deliverables" ? " (from deliverables)" : ""}`
    : "";

  // the project record's values, per billing type
  const recorded = (k: api.BillingType): string => {
    if (!inputs) return "";
    if (k === "quantity_rate") {
      const q = inputs.quantities.find((x) => x.is_primary) ?? inputs.quantities[0];
      return q ? String(Number(q.quantity)) : "";
    }
    if (k === "percentage") {
      const q = inputs.quantities.find((x) => x.is_primary && x.project_value) ?? inputs.quantities.find((x) => x.project_value);
      return q?.project_value ? String(Number(q.project_value)) : "";
    }
    if (!(inputs.hours.total > 0)) return "";
    const total = pct ? inputs.hours.total / (pct / 100) : inputs.hours.total; // whole project when % complete is known
    return String(Math.round(total * 10) / 10);
  };

  // untouched boxes = project record; the fee form's figure only where the project has no record
  useEffect(() => {
    if (!inputs || !currentType) return;
    const fee = Number(currentQuantity) ? String(Number(currentQuantity)) : "";
    setQty((s) => {
      const n = { ...s };
      for (const k of TYPES) {
        if (touched[k]) continue;
        n[k] = recorded(k) || (k === currentType ? fee : "");
      }
      return n;
    });
    // wait for the % complete too, so the first comparison already prices hourly at 100%
    if (progressReady || !inputs.project) setAutoFilled(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs, currentType, currentQuantity, touched, pct, progressReady]);

  // area / rate edited in the quantities panel → reload (untouched boxes refill)
  useEffect(() => {
    const onChange = () => setInputs(null);
    window.addEventListener(QUANTITIES_CHANGED, onChange);
    return () => window.removeEventListener(QUANTITIES_CHANGED, onChange);
  }, []);

  // after manual hours are added: reload the logged hours, let the box refill, then compare
  const [refreshStep, setRefreshStep] = useState(0);
  useEffect(() => {
    if (refreshStep === 1 && inputs) setRefreshStep(2);
    else if (refreshStep === 2) { setRefreshStep(0); compare(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshStep, inputs]);

  const inputsKey = JSON.stringify({ qty, disc });
  const stale = rows.length > 0 && ranKey !== null && ranKey !== inputsKey;

  // first open: compare automatically once the boxes are filled
  useEffect(() => {
    if (open && autoFilled && (progressReady || !inputs?.project) && !autoRan && !busy) {
      setAutoRan(true);
      compare();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoFilled, autoRan, busy, progressReady]);

  const mismatch = (k: api.BillingType, values: number[]) => {
    const v = Number(qty[k]);
    if (!v || !values.length || values.some((r) => Math.abs(r - v) < 0.005)) return null;
    const rec = recorded(k);
    return (
      <div style={{ color: C.amber, marginTop: 2 }}>
        Your value — not the project record.{" "}
        {rec && (
          <button type="button" onClick={() => { setTouched((t) => ({ ...t, [k]: false })); }}
            style={{ fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
            reset
          </button>
        )}
      </div>
    );
  };

  const chip = (label: string, onClick: () => void, title?: string) => (
    <button key={label} type="button" onClick={onClick} title={title}
      style={{ fontSize: 11.5, color: C.teal, background: C.tealBg, border: `1px solid ${C.tealBd}`, borderRadius: 5, padding: "1px 7px", cursor: "pointer", marginRight: 4, marginTop: 4 }}>
      {label}
    </button>
  );
  const hint = (children: React.ReactNode) => (
    <div style={{ fontSize: 11.5, color: C.t4, marginTop: 4, lineHeight: 1.4 }}>{children}</div>
  );
  function sourceHint(k: api.BillingType) {
    if (!inputs) return hint("Loading project data…");
    const set = (v: string) => setManual(k, v);
    if (k === "quantity_rate") {
      if (!inputs.quantities.length) return hint("No area recorded for this project (Django admin → Project Quantities).");
      return hint(<>From project: {inputs.quantities.map((q) =>
        chip(`${fmtNum(q.quantity)} ${q.unit}${q.label ? ` · ${q.label}` : ""}`, () => set(String(Number(q.quantity)))))}
        {mismatch(k, inputs.quantities.map((q) => Number(q.quantity)))}</>);
    }
    if (k === "percentage") {
      const vals = inputs.quantities.filter((q) => q.project_value);
      if (!vals.length) return hint("No project value recorded (set a rate per unit on the project quantity).");
      return hint(<>From project: {vals.map((q) =>
        chip(money(q.project_value, q.currency), () => set(String(Number(q.project_value))),
          `${fmtNum(q.quantity)} ${q.unit} × ${money(q.rate_per_unit, q.currency)}`))}
        {mismatch(k, vals.map((q) => Number(q.project_value)))}</>);
    }
    const h = inputs.hours;
    if (!h.people.length) return hint("No work logged on this project yet.");
    return hint(<>
      Logged {fmtH(h.total)} by {h.people.length} {h.people.length === 1 ? "person" : "people"}
      {chip("use", () => set(String(Math.round(h.total * 10) / 10)))}
      <button type="button" onClick={() => setShowPeople((v) => !v)}
        style={{ fontSize: 11.5, color: C.t3, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
        {showPeople ? "hide" : "who"}
      </button>
      {(() => {
        const pr = projected(h.total);
        if (!pr) return <div style={{ marginTop: 2 }}>Set the project&apos;s % complete to project the total.</div>;
        const est = String(Math.round(pr.hours * 10) / 10);
        return (
          <div style={{ marginTop: 2 }}>
            At {pctLabel}: ≈ {fmtH(pr.hours)} for the whole project{" "}
            {chip("use total", () => set(est), "Price the whole project, not just the hours spent so far")}
          </div>
        );
      })()}
    </>);
  }

  async function compare() {
    setBusy(true); setErr(null);
    setRanKey(JSON.stringify({ qty, disc }));
    try {
      const tpls = await api.fetchFeeTemplates(orgId);
      const out = await Promise.all(tpls.map(async (t) => {
        const q = qty[t.billing_type];
        if (!Number(q)) return { t, p: null, err: `Enter ${INPUT_LABEL[t.billing_type].toLowerCase()}` };
        try {
          if (t.billing_type === "hourly") {
            const qs = new URLSearchParams({ fee_template: String(t.id), hours: q, discount_percentage: disc || "0" });
            return { t, p: await api.call<Preview>(`/api/feecalc/project-calculations/${calcId}/hourly-preview/?${qs}`) };
          }
          return { t, p: (await api.previewFee(t.id, q, disc)) as Preview };
        }
        catch (e) { return { t, p: null, err: errText(e) }; }
      }));
      setRows(out);
      const cur = out.find((r) => r.t.id === currentTemplateId)?.p;
      setCurrent(cur ? Number(cur.final_fee) : null);
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  async function select(t: api.FeeTemplate) {
    const same = t.id === currentTemplateId;
    const msg = same
      ? `Recalculate "${t.name}" with ${INPUT_LABEL[t.billing_type].toLowerCase()} ${fmtNum(qty[t.billing_type])} and ${Number(disc || 0)}% discount? The payment stages are updated.`
      : `Switch this fee to "${t.name}"? Payment stages and auto-generated deliverables will be recreated.`;
    if (!window.confirm(msg)) return;
    setBusy(true); setErr(null);
    try {
      await api.repriceFee(calcId, {
        fee_template: t.id, quantity: qty[t.billing_type], discount_percentage: disc,
      });
      setOpen(false); onApplied();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  function quotePdf(t: api.FeeTemplate, p: Preview) {
    const h = p.hourly;
    const q = Number(p.quantity ?? qty[t.billing_type]);
    const rs = (v: number) => `Rs. ${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const basis =
      t.billing_type === "percentage" ? `${Number(p.rate)}% of project value ${rs(q)}`
        : t.billing_type === "hourly" ? `${q.toLocaleString("en-IN", { maximumFractionDigits: 1 })} h × ${rs(Number(p.rate))} per hour`
          : `${q.toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${p.quantity_unit ?? ""} × ${rs(Number(p.rate))}`;
    downloadFeeQuote({
      organisation: inputs?.organisation_name,
      project: inputs?.project_name ?? "Project",
      client: inputs?.client_name,
      location: inputs?.location,
      method: TYPE_LABEL[t.billing_type],
      templateName: t.name,
      basis,
      currency: p.currency,
      baseFee: Number(p.base_fee),
      discountPct: Number(p.discount_percentage),
      discountAmt: Number(p.discount_amount),
      finalFee: Number(p.final_fee),
      stages: t.billing_type === "hourly" ? undefined : p.stages,
      hourly: t.billing_type === "hourly" ? {
        hours: q, rate: Number(p.rate), percentComplete: pct,
        spentSoFar: h && !h.no_logs ? Number(h.logged_cost) : undefined,
        loggedHours: h && !h.no_logs ? h.logged_hours : undefined,
      } : undefined,
    }).catch((e) => setErr(errText(e)));
  }

  if (!open) return <Btn onClick={() => setOpen(true)}>Compare methods</Btn>;

  const th: React.CSSProperties = { textAlign: "left", fontSize: 11.5, color: C.t3, fontWeight: 700, padding: "6px 8px", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { fontSize: 13, color: C.t2, padding: "8px", borderTop: `1px solid ${C.border}`, verticalAlign: "top" };

  const incompleteCount = rows.filter((r) => r.t.id !== currentTemplateId && !isComplete(r.t)).length;
  const visible = rows
    .filter((r) => showIncomplete || r.t.id === currentTemplateId || isComplete(r.t))
    .sort((a, b) => {
      // rows without a fee always go last
      if (!a.p || !b.p) return Number(!a.p) - Number(!b.p);
      const d = Number(a.p.final_fee) - Number(b.p.final_fee);
      return highFirst ? -d : d;
    });

  return (
    <Card title="Compare fee methods" right={<Btn onClick={() => setOpen(false)}>Close</Btn>}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>
        {TYPES.map((k) => (
          <Field key={k} label={INPUT_LABEL[k]} htmlFor={`cmp-${k}`}>
            <input id={`cmp-${k}`} name={`cmp_${k}`} type="number" min="0" step="any" value={qty[k]}
              onChange={(e) => setManual(k, e.target.value)} style={input} />
            {sourceHint(k)}
          </Field>
        ))}
        <Field label="Discount %" htmlFor="cmp-disc">
          <input id="cmp-disc" name="cmp_disc" type="number" min="0" max="100" step="any" value={disc}
            onChange={(e) => setDisc(e.target.value)} style={input} />
          {savedDiscount !== undefined && Number(disc || 0) !== Number(savedDiscount) &&
            hint(<span style={{ color: C.amber }}>Not saved — the fee has {Number(savedDiscount)}%. Recalculate stages to save it.</span>)}
        </Field>
      </div>
      {showPeople && inputs && inputs.hours.people.length > 0 && (
        <div style={{ marginTop: 10, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 12px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead><tr style={{ color: C.t3, textAlign: "left" }}>
              <th style={{ padding: "4px 6px" }}>Person</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>Work logs</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>of which finalised</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>Manual entries</th>
              <th style={{ padding: "4px 6px", textAlign: "right" }}>Total</th>
            </tr></thead>
            <tbody>
              {inputs.hours.people.map((p) => (
                <tr key={p.user_id} style={{ borderTop: `1px solid ${C.border}`, color: C.t2 }}>
                  <td style={{ padding: "4px 6px" }}>{p.name}</td>
                  <td style={{ padding: "4px 6px", textAlign: "right" }}>{fmtH(p.worklog_hours)}</td>
                  <td style={{ padding: "4px 6px", textAlign: "right", color: C.t4 }}>{fmtH(p.finalised_hours)}</td>
                  <td style={{ padding: "4px 6px", textAlign: "right" }}>{p.manual_hours ? fmtH(p.manual_hours) : "—"}</td>
                  <td style={{ padding: "4px 6px", textAlign: "right", fontWeight: 700, color: C.t1 }}>{fmtH(p.total_hours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {inputs.hours.non_member_hours > 0 && (
            <div style={{ fontSize: 11.5, color: C.t4, marginTop: 6 }}>
              {fmtH(inputs.hours.non_member_hours)} logged by people who aren&apos;t members of this organisation is not counted.
            </div>
          )}
        </div>
      )}
      <div style={{ margin: "10px 0", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
        <Btn kind="primary" disabled={busy} onClick={compare}
          style={stale ? { boxShadow: `0 0 0 3px ${C.amberBd}` } : undefined}>
          {busy ? "Working…" : rows.length ? "Refresh comparison" : "Compare"}
        </Btn>
        {stale && <span style={{ fontSize: 12.5, color: C.amber, fontWeight: 600 }}>Inputs changed — the table below is out of date.</span>}
        {rows.length > 0 && (
          <Btn onClick={() => setHighFirst((v) => !v)}>
            {highFirst ? "Fee: high → low" : "Fee: low → high"}
          </Btn>
        )}
        {incompleteCount > 0 && (
          <label style={{ fontSize: 13, color: C.t2 }}>
            <input type="checkbox" name="show_incomplete" checked={showIncomplete}
              onChange={(e) => setShowIncomplete(e.target.checked)} /> Show incomplete templates ({incompleteCount})
          </label>
        )}
      </div>
      {err && <Msg>{err}</Msg>}

      {rows.length > 0 && (
        <div style={{ overflowX: "auto", opacity: stale ? 0.5 : 1, transition: "opacity .15s" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>Template</th><th style={th}>Rate</th><th style={th}>Base fee</th><th style={th}>Discount</th>
              <th style={th}>Final fee {highFirst ? "↓" : "↑"}</th>
              {pct && <th style={th} title="What each method would have earned at the project's current % complete">At {fmtPct(pct)} (to date)</th>}
              <th style={th}>vs current</th><th style={th}>Stage split</th><th style={th} />
            </tr></thead>
            <tbody>
              {visible.map(({ t, p, err: rowErr }) => {
                const isCur = t.id === currentTemplateId;
                const final = p ? Number(p.final_fee) : null;
                const diff = final !== null && current !== null ? final - current : null;
                const h = p?.hourly;
                const disAmt = p ? Number(p.discount_amount) : 0;
                return (
                  <Fragment key={t.id}>
                  <tr style={{ background: isCur ? C.amberBg : undefined }}>
                    <td style={td}>
                      <strong style={{ color: C.t1 }}>{t.name}</strong>{isCur && " (current)"}
                      <div style={{ fontSize: 11.5, color: C.t3 }}>{TYPE_LABEL[t.billing_type]}</div>
                    </td>
                    {p ? (<>
                      <td style={td}>
                        {t.billing_type === "percentage" ? `${Number(p.rate)}%`
                          : t.billing_type === "hourly" ? `${money(p.rate, p.currency)}/h` : money(p.rate, p.currency)}
                        {h && !h.no_logs && (
                          <div style={{ fontSize: 11.5, color: C.t3 }}>
                            blended, {h.people.length} {h.people.length === 1 ? "person" : "people"}{" "}
                            <button type="button" onClick={() => setOpenRates((v) => (v === t.id ? null : t.id))}
                              style={{ fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
                              {openRates === t.id ? "hide" : "per person"}
                            </button>
                          </div>
                        )}
                        {h && !h.no_logs && pct && (() => {
                          const pr = projected(h.logged_hours, Number(h.logged_cost))!;
                          return (
                            <div style={{ fontSize: 11.5, color: C.indigo, marginTop: 3 }}>
                              At {pctLabel}: ≈ {fmtH(pr.hours)}, ≈ {money(pr.cost, p.currency)} for the whole project
                              (before discount; {money(Number(h.logged_cost), p.currency)} spent so far)
                            </div>
                          );
                        })()}
                        {h?.no_logs && <div style={{ fontSize: 11.5, color: C.t4 }}>default rate — no hours logged yet</div>}
                      </td>
                      <td style={td}>
                        {money(p.base_fee, p.currency)}
                        {t.billing_type !== "percentage" && (
                          <div style={{ fontSize: 11.5, color: C.t4 }}>
                            {fmtNum(p.quantity ?? qty[t.billing_type])} {t.billing_type === "hourly" ? "h" : (p.quantity_unit ?? "")} × {money(p.rate, p.currency)}
                          </div>
                        )}
                      </td>
                      <td style={{ ...td, color: disAmt > 0 ? C.red : C.t4 }}>
                        {disAmt > 0 ? <>−{money(disAmt, p.currency)}<div style={{ fontSize: 11.5 }}>{Number(p.discount_percentage)}%</div></> : "—"}
                      </td>
                      <td style={{ ...td, fontWeight: 700, color: C.t1 }}>
                        {money(p.final_fee, p.currency)}
                        {isCur && savedFinalFee !== undefined && Math.abs(Number(savedFinalFee) - Number(p.final_fee)) > 0.005 && (
                          <div style={{ fontSize: 11.5, fontWeight: 400, color: C.amber }}>
                            saved fee {money(savedFinalFee, p.currency)} — Apply to save these inputs
                          </div>
                        )}
                      </td>
                      {pct && (
                        <td style={td}>
                          {(() => {
                            if (t.billing_type === "hourly") {
                              if (!h || h.no_logs) return <span style={{ color: C.t4 }}>—</span>;
                              const v = Number(h.logged_cost) * (1 - Number(p.discount_percentage) / 100);
                              return (<>
                                <strong style={{ color: C.t1 }}>{money(v, p.currency)}</strong>
                                <div style={{ fontSize: 11.5, color: C.t4 }}>hours worked so far</div>
                              </>);
                            }
                            const atPct = Number(p.final_fee) * pct / 100;
                            const st = nearestStage(p.stages, pct);
                            return (<>
                              <strong style={{ color: C.t1 }}>{money(atPct, p.currency)}</strong>
                              <div style={{ fontSize: 11.5, color: C.t4 }}>{fmtPct(pct)} of final fee</div>
                              {st && (
                                <div style={{ fontSize: 11.5, color: C.t3 }} title="Stages are billed whole — this is the nearest stage boundary">
                                  by stage, {st.label} ({fmtPct(st.cum)}): {money(Number(p.final_fee) * st.cum / 100, p.currency)}
                                </div>
                              )}
                            </>);
                          })()}
                        </td>
                      )}
                      <td style={{ ...td, color: diff === null || isCur ? C.t4 : diff > 0 ? C.green : C.red }}>
                        {isCur || diff === null ? "—" : `${diff > 0 ? "+" : ""}${money(diff, p.currency)}`}
                      </td>
                      <td style={td}>
                        {t.billing_type === "hourly" ? (
                          <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                            Billed on hours worked
                            {h && !h.no_logs && (
                              <div style={{ color: C.t3 }}>
                                {pct ? `at ${pctLabel}: ` : "to date: "}
                                <strong style={{ color: C.t1 }}>{money(Number(h.logged_cost) * (1 - Number(p.discount_percentage) / 100), p.currency)}</strong>{" "}
                                billable so far
                              </div>
                            )}
                          </div>
                        ) : (p.stages.map((s) => `${Number(s.fee_percentage)}%`).join(" · ") || "no stages")}
                      </td>
                    </>) : (
                      <td style={{ ...td, color: C.t4 }} colSpan={pct ? 7 : 6}>{rowErr}</td>
                    )}
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      {p && (
                        <Btn disabled={busy} style={{ marginRight: 6 }} title="Download a quotation PDF for this fee method"
                          onClick={() => quotePdf(t, p)}>Quote PDF</Btn>
                      )}
                      {!isCur && p && (isComplete(t)
                        ? <Btn kind="primary" disabled={busy} onClick={() => select(t)}>Use this</Btn>
                        : <span style={{ fontSize: 11.5, color: C.red }}>stages ≠ 100%</span>)}
                      {isCur && p && savedFinalFee !== undefined && Math.abs(Number(savedFinalFee) - Number(p.final_fee)) > 0.005 && (
                        <Btn kind="primary" disabled={busy} onClick={() => select(t)}>Apply</Btn>
                      )}
                    </td>
                  </tr>
                  {h && openRates === t.id && (
                    <tr style={{ background: isCur ? C.amberBg : undefined }}>
                      <td style={{ ...td, borderTop: "none" }} />
                      <td style={{ ...td, borderTop: "none" }} colSpan={pct ? 8 : 7}>
                        <HourlyPeople h={h} currency={p!.currency} calcId={calcId} templateId={t.id}
                          projectId={inputs?.project} orgId={orgId} canEdit={!!p!.can_edit}
                          onChanged={(what) => {
                            if (what === "hours") { setInputs(null); setRefreshStep(1); }
                            else compare();
                          }} />
                        <div style={{ fontSize: 11.5, color: C.t4, marginTop: 6 }}>
                          Each hour is priced at that person&apos;s billing rate on this template for the date it was logged
                          (project-specific rate first, then template-wide, else the default {money(h.default_rate, p!.currency)}/h).
                          {Math.abs(h.hours - h.logged_hours) > 0.01 &&
                            ` Pricing ${fmtH(h.hours)} at the team's blended rate (${fmtH(h.logged_hours)} logged so far).`}
                          {h.non_member_hours > 0 && ` ${fmtH(h.non_member_hours)} by non-members not counted.`}
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ fontSize: 12, color: C.t4, marginTop: 8 }}>
        Hourly fees use each member&apos;s own rate, blended by who logged how much; the hours entered are priced at that blended rate
        (logged hours so far are hours already spent, not the final total). Switching is refused by the server once anything is invoiced, paid, waived or billed.
      </div>
    </Card>
  );
}