"use client";
// Side-by-side comparison of every active fee template, then "Use this" to switch.
import { useState } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { Btn, Card, Field, Msg, errText, input, money } from "./ui";

const TYPE_LABEL: Record<api.BillingType, string> = {
  quantity_rate: "Quantity × rate", percentage: "% of project value", hourly: "Hourly",
};
const INPUT_LABEL: Record<api.BillingType, string> = {
  quantity_rate: "Area / quantity", percentage: "Project value", hourly: "Estimated hours",
};
const TYPES: api.BillingType[] = ["quantity_rate", "percentage", "hourly"];

// false for templates with no stages (total 0) or a split other than 100%
const isComplete = (t: api.FeeTemplate) => Math.abs(Number(t.total_stage_percentage) - 100) < 0.005;

export default function CompareMethods({ orgId, calcId, currentTemplateId, currentType, currentQuantity,
  currentDiscount, onApplied }: {
  orgId: number; calcId: number; currentTemplateId: number; currentType: api.BillingType;
  currentQuantity: string | number; currentDiscount: string | number; currency: string;
  onApplied: () => void;
}) {
  const [open, setOpen] = useState(false);
  // one quantity per billing type, because "quantity" means a different thing for each
  const [qty, setQty] = useState<Record<api.BillingType, string>>({
    quantity_rate: "", percentage: "", hourly: "", [currentType]: String(Number(currentQuantity)),
  } as Record<api.BillingType, string>);
  const [disc, setDisc] = useState(String(Number(currentDiscount)));
  const [rows, setRows] = useState<{ t: api.FeeTemplate; p: api.FeePreview | null; err?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [highFirst, setHighFirst] = useState(true);

  async function compare() {
    setBusy(true); setErr(null);
    try {
      const tpls = await api.fetchFeeTemplates(orgId);
      const out = await Promise.all(tpls.map(async (t) => {
        const q = qty[t.billing_type];
        if (!Number(q)) return { t, p: null, err: `Enter ${INPUT_LABEL[t.billing_type].toLowerCase()}` };
        try { return { t, p: await api.previewFee(t.id, q, disc) }; }
        catch (e) { return { t, p: null, err: errText(e) }; }
      }));
      setRows(out);
      const cur = out.find((r) => r.t.id === currentTemplateId)?.p;
      setCurrent(cur ? Number(cur.final_fee) : null);
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  async function select(t: api.FeeTemplate) {
    if (!window.confirm(`Switch this fee to "${t.name}"? Payment stages and auto-generated deliverables will be recreated.`)) return;
    setBusy(true); setErr(null);
    try {
      await api.repriceFee(calcId, {
        fee_template: t.id, quantity: qty[t.billing_type], discount_percentage: disc,
      });
      setOpen(false); onApplied();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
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
              onChange={(e) => setQty((s) => ({ ...s, [k]: e.target.value }))} style={input} />
          </Field>
        ))}
        <Field label="Discount %" htmlFor="cmp-disc">
          <input id="cmp-disc" name="cmp_disc" type="number" min="0" max="100" step="any" value={disc}
            onChange={(e) => setDisc(e.target.value)} style={input} />
        </Field>
      </div>
      <div style={{ margin: "10px 0", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
        <Btn kind="primary" disabled={busy} onClick={compare}>{busy ? "Working…" : rows.length ? "Refresh comparison" : "Compare"}</Btn>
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
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>Template</th><th style={th}>Rate</th><th style={th}>Base fee</th>
              <th style={th}>Final fee {highFirst ? "↓" : "↑"}</th><th style={th}>vs current</th><th style={th}>Stage split</th><th style={th} />
            </tr></thead>
            <tbody>
              {visible.map(({ t, p, err: rowErr }) => {
                const isCur = t.id === currentTemplateId;
                const final = p ? Number(p.final_fee) : null;
                const diff = final !== null && current !== null ? final - current : null;
                return (
                  <tr key={t.id} style={{ background: isCur ? C.amberBg : undefined }}>
                    <td style={td}>
                      <strong style={{ color: C.t1 }}>{t.name}</strong>{isCur && " (current)"}
                      <div style={{ fontSize: 11.5, color: C.t3 }}>{TYPE_LABEL[t.billing_type]}</div>
                    </td>
                    {p ? (<>
                      <td style={td}>{t.billing_type === "percentage" ? `${Number(p.rate)}%` : money(p.rate, p.currency)}</td>
                      <td style={td}>{money(p.base_fee, p.currency)}</td>
                      <td style={{ ...td, fontWeight: 700, color: C.t1 }}>{money(p.final_fee, p.currency)}</td>
                      <td style={{ ...td, color: diff === null || isCur ? C.t4 : diff > 0 ? C.green : C.red }}>
                        {isCur || diff === null ? "—" : `${diff > 0 ? "+" : ""}${money(diff, p.currency)}`}
                      </td>
                      <td style={td}>{p.stages.map((s) => `${Number(s.fee_percentage)}%`).join(" · ") || "no stages"}</td>
                    </>) : (
                      <td style={{ ...td, color: C.t4 }} colSpan={5}>{rowErr}</td>
                    )}
                    <td style={td}>
                      {!isCur && p && (isComplete(t)
                        ? <Btn kind="primary" disabled={busy} onClick={() => select(t)}>Use this</Btn>
                        : <span style={{ fontSize: 11.5, color: C.red }}>stages ≠ 100%</span>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ fontSize: 12, color: C.t4, marginTop: 8 }}>
        Hourly fees are an estimate from the hours entered. Switching is refused by the server once anything is invoiced, paid, waived or billed.
      </div>
    </Card>
  );
}