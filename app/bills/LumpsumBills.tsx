"use client";
// app/bills/LumpsumBills.tsx — itemised lump-sum bills for a project.
// Pick a fee stage, then tick which items count toward it ("In fee"); the rest
// are extra, over and above the fee. Without a stage the whole bill is extra.
// Qty and rate are optional — an amount alone is enough. Items can also be
// edited as JSON, or pasted from any AI using the copyable prompt.
// Rendered with the same SVG bill templates; rows go in the template's id="items" box.
import { useCallback, useEffect, useState } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { DetailsFields, filledDetails } from "./BillDetails";
import { BillRow } from "./BillsTab";
import { amountInWords } from "./amountWords";
import { Btn, Card, Field, ListSkeleton, Msg, errText, input, money } from "./ui";

/** `note` is the small text printed under the item. It is stored as the 2nd line of the description. */
interface Row { description: string; note: string; quantity: string; unit: string; rate: string; amount: string; adjust: boolean }
const blank = (adjust = false): Row => ({ description: "", note: "", quantity: "", unit: "", rate: "", amount: "", adjust });
const splitDesc = (d: string) => {
  const [first, ...rest] = d.split(/\r?\n/);
  return { description: first.trim(), note: rest.join(" ").trim() };
};
const joinDesc = (r: Row) => (r.note.trim() ? `${r.description.trim()}\n${r.note.trim()}` : r.description.trim());
const DESC_MAX = 300; // item + note together
const n = (v: string) => Number(String(v).replace(/[,₹\s]/g, ""));
/** rate given → qty (default 1) × rate; else the amount typed */
const amountOf = (r: Row) => (r.rate.trim() !== "" ? (n(r.quantity) || 1) * (n(r.rate) || 0) : n(r.amount) || 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const stageLabel = (i: api.Instalment) => i.stage_name_snapshot ?? i.stage_name ?? i.name ?? i.label ?? `Stage ${i.id}`;

// ── JSON in / out ───────────────────────────────────────────────────────────
export const toJson = (title: string, rows: Row[], withStage: boolean) =>
  JSON.stringify({
    title,
    items: rows.filter((r) => r.description.trim() || amountOf(r)).map((r) => ({
      description: r.description,
      ...(r.note.trim() ? { note: r.note.trim() } : {}),
      ...(r.quantity.trim() ? { quantity: n(r.quantity) } : {}),
      ...(r.unit.trim() ? { unit: r.unit } : {}),
      ...(r.rate.trim() ? { rate: n(r.rate) } : { amount: n(r.amount) || 0 }),
      ...(withStage ? { in_fee: r.adjust } : {}),
    })),
  }, null, 2);

function pick(o: Record<string, unknown>, keys: string[]) {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
  return undefined;
}
export function fromJson(text: string): { title?: string; rows: Row[] } {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i); // AI answers often wrap JSON in ``` fences
  if (fence) t = fence[1].trim();
  let data: unknown;
  try { data = JSON.parse(t); } catch { throw new Error("That isn't valid JSON. Paste only the JSON (an object with \"items\", or a list)."); }
  const obj = (Array.isArray(data) ? { items: data } : data) as Record<string, unknown>;
  const items = (obj.items ?? obj.lines ?? obj.rows) as unknown;
  if (!Array.isArray(items) || items.length === 0) throw new Error("No items found — expected \"items\": [ … ].");
  const rows = items.map((raw, i) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const parts = splitDesc(String(pick(o, ["description", "desc", "item", "name", "particulars", "title"]) ?? "").trim());
    const description = parts.description;
    const note = String(pick(o, ["note", "notes", "details", "detail", "sub", "small"]) ?? parts.note).replace(/\s+/g, " ").trim();
    if (!description) throw new Error(`Item ${i + 1} has no description.`);
    const s = (v: unknown) => (v === undefined ? "" : String(v).replace(/[,₹\s]/g, ""));
    const rate = s(pick(o, ["rate", "price", "unit_price", "unit_rate"]));
    const amount = s(pick(o, ["amount", "total", "value", "cost"]));
    if (description.length + note.length + 1 > DESC_MAX) throw new Error(`Item ${i + 1}: description and note together can have up to ${DESC_MAX - 1} characters.`);
    if (!rate && !amount) throw new Error(`Item ${i + 1} ("${description}") needs a rate or an amount.`);
    if ((rate && isNaN(Number(rate))) || (amount && isNaN(Number(amount)))) throw new Error(`Item ${i + 1}: rate/amount must be numbers.`);
    const adj = pick(o, ["in_fee", "adjust_fee", "adjust", "include", "included", "deduct", "deducted"]);
    return {
      description,
      note,
      quantity: s(pick(o, ["quantity", "qty", "count", "nos"])),
      unit: String(pick(o, ["unit", "uom", "units"]) ?? ""),
      rate,
      amount: rate ? "" : amount,
      adjust: adj === undefined ? false : adj === true || /^(true|yes|y|1)$/i.test(String(adj)),
    };
  });
  const title = pick(obj, ["title", "bill_title", "heading"]);
  return { title: title === undefined ? undefined : String(title), rows };
}

const AI_PROMPT = `Convert my bill items below into JSON for a lump-sum bill, exactly in this shape and nothing else:

{
  "title": "Additional services",
  "items": [
    { "description": "3D exterior views", "note": "Front, side and night views", "quantity": 4, "unit": "nos", "rate": 6250, "in_fee": false },
    { "description": "Revised working drawings", "amount": 10000, "in_fee": true }
  ]
}

Rules:
- One object per item. "description" is required.
- "note" is optional: one short line of detail, printed in small letters under the item.
- Use "quantity" + "rate" when the item is counted (e.g. 4 nos × 6250); otherwise just "amount".
- "unit" is optional (nos, sqft, visits, days…).
- Numbers only — no ₹ sign, no commas.
- "in_fee": true if the item is part of the main project fee (to be deducted from it), false if it is extra. If I don't say, use false.
- Reply with the JSON only.

My items:
`;

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const ta = document.createElement("textarea");
  ta.value = text; document.body.appendChild(ta); ta.select();
  const ok = document.execCommand("copy"); ta.remove(); return ok;
}

// ── form ────────────────────────────────────────────────────────────────────
function LumpsumForm({ projectId, insts, templates, cur, edit, onDone, onCancel }: {
  projectId: number; insts: api.Instalment[]; templates: api.BillTemplate[]; cur: string;
  edit?: api.Bill; onDone: () => void; onCancel: () => void;
}) {
  const [title, setTitle] = useState(edit?.title || "Additional services");
  const [rows, setRows] = useState<Row[]>(
    edit?.items?.length
      ? edit.items.map((i) => ({
          ...splitDesc(i.description),
          quantity: Number(i.quantity) !== 1 || i.unit ? String(Number(i.quantity)) : "",
          unit: i.unit ?? "",
          rate: Number(i.quantity) !== 1 || i.unit ? String(Number(i.rate)) : "",
          amount: Number(i.quantity) !== 1 || i.unit ? "" : String(Number(i.amount ?? i.rate)),
          adjust: !!i.adjust_fee,
        }))
      : [blank()],
  );
  const [stage, setStage] = useState<string>(edit?.instalment ? String(edit.instalment) : "");
  const [disc, setDisc] = useState<string>(edit && Number(edit.discount_percentage) ? String(Number(edit.discount_percentage)) : "");
  const [tpl, setTpl] = useState(templates[0] ? String(templates[0].id) : "");
  const [billNo, setBillNo] = useState("");
  const [issue, setIssue] = useState(false);
  const [note, setNote] = useState("");
  const [details, setDetails] = useState<api.BillDetails>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonMsg, setJsonMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const withStage = stage !== "";
  const set = <K extends keyof Row>(i: number, k: K, v: Row[K]) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const gross = r2(rows.reduce((t, r) => t + amountOf(r), 0));
  const d = Math.min(Math.max(n(disc) || 0, 0), 99.99);
  const discAmt = r2(gross * d / 100);
  const total = r2(gross - discAmt);
  const feeGross = withStage ? rows.reduce((t, r) => t + (r.adjust ? amountOf(r) : 0), 0) : 0;
  const feePart = Math.min(r2(feeGross - feeGross * d / 100), total);
  const extraPart = r2(total - feePart);
  const discBad = disc.trim() !== "" && (isNaN(n(disc)) || n(disc) < 0 || n(disc) >= 100);
  const valid = rows.length > 0 && rows.every((r) => r.description.trim() && amountOf(r) >= 0 && (r.rate.trim() !== "" || r.amount.trim() !== ""))
    && total > 0 && (!withStage || feePart > 0) && !discBad;
  const open = insts.filter((i) => i.status !== "paid" && i.status !== "waived");
  const stageInst = insts.find((i) => String(i.id) === stage);

  function chooseStage(v: string) {
    // first time a stage is chosen, tick every item; going back to "extra" unticks them
    if (v && !stage && !rows.some((r) => r.adjust)) setRows((rs) => rs.map((r) => ({ ...r, adjust: true })));
    if (!v) setRows((rs) => rs.map((r) => ({ ...r, adjust: false })));
    setStage(v);
  }

  function openJson() {
    setJsonText(toJson(title, rows, withStage));
    setJsonMsg(null);
    setJsonOpen(true);
  }
  function applyJson() {
    try {
      const { title: t, rows: rs } = fromJson(jsonText);
      if (t !== undefined) setTitle(t);
      setRows(withStage ? rs : rs.map((r) => ({ ...r, adjust: false })));
      setJsonMsg({ ok: true, text: `Loaded ${rs.length} item${rs.length === 1 ? "" : "s"}.${!withStage && rs.some((r) => r.adjust) ? " Pick a fee stage to use the in_fee ticks." : ""}` });
    } catch (e) { setJsonMsg({ ok: false, text: errText(e) }); }
  }

  async function submit() {
    if (!valid) {
      return setErr(withStage && feePart <= 0
        ? "Tick at least one item to count toward the fee stage, or choose Extra."
        : "Each item needs a description and a rate or an amount.");
    }
    if (!edit && !tpl) return setErr("Pick a bill template.");
    const items = rows.map((r) => ({
      description: joinDesc(r),
      ...(r.quantity.trim() ? { quantity: String(n(r.quantity)) } : {}),
      unit: r.unit.trim(),
      ...(r.rate.trim() ? { rate: String(n(r.rate)) } : { amount: String(n(r.amount)) }),
      adjust_fee: withStage ? r.adjust : false,
    }));
    setBusy(true); setErr(null);
    try {
      if (edit) {
        await api.updateLumpsumBill(edit.id, { title, items, adjust_instalment: withStage ? Number(stage) : null, discount_percentage: String(d) });
      } else {
        await api.createLumpsumBill({
          project: projectId, title, items, adjust_instalment: withStage ? Number(stage) : null,
          discount_percentage: d ? String(d) : undefined,
          print_note: note.trim() || undefined,
          ...filledDetails(details),
          template: Number(tpl), bill_number: billNo.trim() || undefined, issue,
        });
      }
      onDone();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  const cell = { ...input, padding: "6px 8px", fontSize: 13 };
  const th = { padding: "4px 6px", fontWeight: 600 } as const;
  const linkBtn = { fontSize: 12.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 } as const;

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
        <Field label="Title" htmlFor="ls-title">
          <input id="ls-title" name="title" autoComplete="off" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} style={input} />
        </Field>
        <Field label="Fee stage for items that count toward the fee" htmlFor="ls-stage">
          <select id="ls-stage" name="adjust_instalment" value={stage} onChange={(e) => chooseStage(e.target.value)} style={input}>
            <option value="">None — the whole bill is extra</option>
            {open.map((i) => {
              const left = Number(i.amount) - Number(i.invoiced_amount ?? 0);
              return <option key={i.id} value={i.id}>{stageLabel(i)} (≈ {money(left, cur)} unbilled)</option>;
            })}
            {edit?.instalment && !open.some((i) => i.id === edit.instalment) && (
              <option value={edit.instalment}>{edit.stage_name}</option>
            )}
          </select>
          {insts.length === 0 && (
            <div style={{ fontSize: 11.5, color: C.t4, marginTop: 4 }}>
              No fee stages to pick: this project has no confirmed fee yet, so bills can only be extra.
            </div>
          )}
        </Field>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr style={{ color: C.t3, textAlign: "left", fontSize: 12 }}>
            <th style={{ ...th, width: 28 }}>#</th>
            {withStage && <th style={{ ...th, width: 56, textAlign: "center" }} title="Ticked = counts toward the fee stage (deducted from the fee); unticked = extra">In fee</th>}
            <th style={th}>Description</th>
            <th style={{ ...th, width: 76 }}>Qty <span style={{ fontWeight: 400, color: C.t4 }}>opt.</span></th>
            <th style={{ ...th, width: 84 }}>Unit</th>
            <th style={{ ...th, width: 110 }}>Rate <span style={{ fontWeight: 400, color: C.t4 }}>opt.</span></th>
            <th style={{ ...th, width: 130, textAlign: "right" }}>Amount</th>
            <th style={{ width: 30 }} />
          </tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const byRate = r.rate.trim() !== "";
              return (
                <tr key={i} style={{ background: withStage && !r.adjust ? C.indigoBg : undefined }}>
                  <td style={{ padding: "3px 6px", color: C.t4 }}>{i + 1}</td>
                  {withStage && (
                    <td style={{ padding: "3px 6px", textAlign: "center" }}>
                      <input type="checkbox" aria-label={`Item ${i + 1} counts toward the fee`} checked={r.adjust}
                        onChange={(e) => set(i, "adjust", e.target.checked)} />
                    </td>
                  )}
                  <td style={{ padding: "3px 4px" }}>
                    <input aria-label={`Item ${i + 1} description`} name="description" autoComplete="off" maxLength={DESC_MAX - 1 - r.note.length}
                      placeholder="e.g. 3D exterior views" value={r.description} onChange={(e) => set(i, "description", e.target.value)} style={cell} />
                    <input aria-label={`Item ${i + 1} small note`} name="note" autoComplete="off" maxLength={DESC_MAX - 1 - r.description.length}
                      placeholder="Small note under the item (optional)" value={r.note} onChange={(e) => set(i, "note", e.target.value)}
                      style={{ ...cell, marginTop: 3, padding: "4px 8px", fontSize: 11.5, color: C.t3 }} />
                  </td>
                  <td style={{ padding: "3px 4px" }}>
                    <input aria-label={`Item ${i + 1} quantity`} name="quantity" type="number" min="0" step="any" placeholder="1"
                      value={r.quantity} onChange={(e) => set(i, "quantity", e.target.value)} style={cell} />
                  </td>
                  <td style={{ padding: "3px 4px" }}>
                    <input aria-label={`Item ${i + 1} unit`} name="unit" autoComplete="off" maxLength={20} placeholder="nos"
                      value={r.unit} onChange={(e) => set(i, "unit", e.target.value)} style={cell} />
                  </td>
                  <td style={{ padding: "3px 4px" }}>
                    <input aria-label={`Item ${i + 1} rate`} name="rate" type="number" min="0" step="any" placeholder="—"
                      value={r.rate} onChange={(e) => set(i, "rate", e.target.value)} style={cell} />
                  </td>
                  <td style={{ padding: "3px 4px", textAlign: "right" }}>
                    {byRate ? (
                      <div title="Qty × rate" style={{ padding: "6px 8px", fontWeight: 600, color: C.t1 }}>{money(amountOf(r), cur)}</div>
                    ) : (
                      <input aria-label={`Item ${i + 1} amount`} name="amount" type="number" min="0" step="any" placeholder="Amount"
                        value={r.amount} onChange={(e) => set(i, "amount", e.target.value)} style={{ ...cell, textAlign: "right" }} />
                    )}
                  </td>
                  <td>
                    {rows.length > 1 && (
                      <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                        style={{ border: "none", background: "none", color: C.red, cursor: "pointer", fontSize: 15 }}>×</button>
                    )}
                  </td>
                </tr>
              );
            })}
            <tr style={{ borderTop: `1px solid ${C.borderMd}` }}>
              <td />
              <td colSpan={withStage ? 2 : 1} style={{ padding: "6px 4px" }}>
                <span style={{ display: "inline-flex", gap: 14 }}>
                  <button type="button" style={linkBtn} onClick={() => setRows((rs) => [...rs, blank(withStage)])}>+ Add item</button>
                  <button type="button" style={linkBtn} onClick={() => (jsonOpen ? setJsonOpen(false) : openJson())}>
                    {jsonOpen ? "Close JSON" : "Edit as JSON / paste from AI"}
                  </button>
                </span>
              </td>
              <td colSpan={3} style={{ padding: "6px", textAlign: "right", fontWeight: 700, color: C.t2 }}>{d ? "Items total" : "Total"}</td>
              <td style={{ padding: "6px", textAlign: "right", fontWeight: 700, color: C.t1 }}>{money(gross, cur)}</td>
              <td />
            </tr>
            <tr>
              <td />
              <td colSpan={withStage ? 2 : 1} />
              <td colSpan={3} style={{ padding: "4px 6px", textAlign: "right", color: C.t3 }}>
                <label style={{ display: "inline-flex", gap: 6, alignItems: "center", justifyContent: "flex-end" }}>
                  Discount % <span style={{ color: C.t4 }}>(optional)</span>
                  <input aria-label="Discount percentage" name="discount_percentage" type="number" min="0" max="99.99" step="any"
                    placeholder="0" value={disc} onChange={(e) => setDisc(e.target.value)}
                    style={{ ...cell, width: 80, textAlign: "right", borderColor: discBad ? C.red : undefined }} />
                </label>
              </td>
              <td style={{ padding: "4px 6px", textAlign: "right", color: discAmt ? C.red : C.t4 }}>{discAmt ? `− ${money(discAmt, cur)}` : "—"}</td>
              <td />
            </tr>
            {d > 0 && (
              <tr>
                <td />
                <td colSpan={withStage ? 2 : 1} />
                <td colSpan={3} style={{ padding: "4px 6px", textAlign: "right", fontWeight: 700, color: C.t2 }}>Total</td>
                <td style={{ padding: "4px 6px", textAlign: "right", fontWeight: 700, color: C.t1 }}>{money(total, cur)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* totals: fee part / extra part / words */}
      <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 12.5, color: C.t3, alignItems: "flex-end", textAlign: "right" }}>
        {withStage && (
          <>
            <div>Counts toward {stageInst ? stageLabel(stageInst) : "the fee stage"}{d ? " (after discount)" : ""}: <strong style={{ color: C.teal }}>{money(feePart, cur)}</strong></div>
            <div>Extra, over and above the fee: <strong style={{ color: C.indigo }}>{money(extraPart, cur)}</strong></div>
          </>
        )}
        {total > 0 && cur === "INR" && (
          <div style={{ fontStyle: "italic", color: C.t2 }}>({amountInWords(total)})</div>
        )}
      </div>

      {jsonOpen && (
        <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12.5, color: C.t3 }}>
            Edit the items below, or paste JSON from an AI: click <strong>Copy AI prompt</strong>, paste it into ChatGPT, Claude or any
            assistant with your list of items under it, and paste its answer here. Then <strong>Apply</strong>.
            {withStage ? <> <code>&quot;in_fee&quot;: true</code> = counts toward the fee stage.</> : null}
          </div>
          <textarea aria-label="Items as JSON" name="items_json" spellCheck={false} value={jsonText}
            onChange={(e) => { setJsonText(e.target.value); setJsonMsg(null); }}
            style={{ ...input, minHeight: 200, fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: 12.5, lineHeight: 1.5 }} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Btn kind="primary" onClick={applyJson}>Apply</Btn>
            <Btn onClick={async () => setJsonMsg((await copy(AI_PROMPT)) ? { ok: true, text: "Prompt copied — paste it into your AI, add your items under it." } : { ok: false, text: "Couldn't copy — select the prompt manually." })}>Copy AI prompt</Btn>
            <Btn onClick={() => { setJsonText(toJson(title, rows, withStage)); setJsonMsg(null); }}>Reset to current items</Btn>
          </div>
          {jsonMsg && <Msg kind={jsonMsg.ok ? "ok" : "error"}>{jsonMsg.text}</Msg>}
        </div>
      )}

      {!edit && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
          <Field label="Bill template" htmlFor="ls-tpl">
            <select id="ls-tpl" name="template" value={tpl} onChange={(e) => setTpl(e.target.value)} style={input}>
              {templates.length === 0 && <option value="">No active templates</option>}
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Bill number (blank = next automatic)" htmlFor="ls-no">
            <input id="ls-no" name="bill_number" autoComplete="off" maxLength={60} value={billNo} onChange={(e) => setBillNo(e.target.value)} style={input} />
          </Field>
        </div>
      )}
      {!edit && <DetailsFields id="ls" value={details} onChange={setDetails} clientHint="Empty = same as this project's last bill" />}
      {!edit && (
        <Field label="Note on the bill (optional — empty = automatic, e.g. “will be adjusted against Stage 2”)" htmlFor="ls-note">
          <textarea id="ls-note" name="print_note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder={withStage ? "Automatic: this amount will be adjusted against the chosen stage" : "Automatic: additional services, over and above the agreed fee"}
            style={{ ...input, fontSize: 13, resize: "vertical" }} />
        </Field>
      )}
      {!edit && (
        <label style={{ fontSize: 13 }}><input type="checkbox" name="issue" checked={issue} onChange={(e) => setIssue(e.target.checked)} /> Issue now (shows to the client; leave unticked to sign first)</label>
      )}
      <div style={{ fontSize: 12, color: C.t4 }}>
        {withStage
          ? "Ticked items are invoiced against the fee stage and their payments count toward it (paid first). Unticked items are extra."
          : "Extra: doesn't change the fee or its stages. Payments are added to the project's revenue."}
        {" "}The bill PDF shows all items, the total, and the total in words ({"{{amount_in_words}}"}).
      </div>
      {err && <Msg>{err}</Msg>}
      <div style={{ display: "flex", gap: 8 }}>
        <Btn kind="primary" disabled={busy || !valid} onClick={submit}>{busy ? "Saving…" : edit ? "Save changes" : "Create bill"}</Btn>
        <Btn disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  );
}

// move an existing (signed / issued) bill to another fee stage, or make it extra — until a payment is recorded
function AllocatePanel({ bill, insts, cur, onDone, onCancel }: {
  bill: api.Bill; insts: api.Instalment[]; cur: string; onDone: () => void; onCancel: () => void;
}) {
  const [stage, setStage] = useState(bill.adjusts_fee && bill.instalment ? String(bill.instalment) : "");
  const [ticks, setTicks] = useState<Record<number, boolean>>(
    Object.fromEntries((bill.items ?? []).map((i) => [i.id!, !!i.adjust_fee])),
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const items = bill.items ?? [];
  const d = Number(bill.discount_percentage) || 0;
  const feeGross = stage ? items.reduce((t, i) => t + (ticks[i.id!] ? Number(i.amount) : 0), 0) : 0;
  const fee = r2(feeGross - feeGross * d / 100);
  const open = insts.filter((i) => i.status !== "paid" && i.status !== "waived");

  function choose(v: string) {
    if (v && !stage && !Object.values(ticks).some(Boolean)) setTicks(Object.fromEntries(items.map((i) => [i.id!, true])));
    setStage(v);
  }
  async function save() {
    setBusy(true); setErr(null);
    try { await api.allocateLumpsumBill(bill.id, stage ? Number(stage) : null, stage ? ticks : {}); onDone(); }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, margin: "4px 0 10px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 12.5, color: C.t3 }}>
        Choose which fee stage this bill counts toward, and which items. The printed bill doesn&apos;t change
        {bill.is_signed ? ", so the signature stays" : ""}{bill.status === "issued" ? "; the stage invoices are moved for you" : ""}.
      </div>
      <Field label="Fee stage" htmlFor={`al-${bill.id}`}>
        <select id={`al-${bill.id}`} name="adjust_instalment" value={stage} onChange={(e) => choose(e.target.value)} style={{ ...input, maxWidth: 420 }}>
          <option value="">None — the whole bill is extra</option>
          {open.map((i) => <option key={i.id} value={i.id}>{stageLabel(i)} (≈ {money(Number(i.amount) - Number(i.invoiced_amount ?? 0), cur)} unbilled)</option>)}
        </select>
      </Field>
      {stage && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 13 }}>
          {items.map((i, k) => (
            <label key={i.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="checkbox" checked={!!ticks[i.id!]} onChange={(e) => setTicks((t) => ({ ...t, [i.id!]: e.target.checked }))} />
              <span style={{ flex: 1 }}>{k + 1}. {splitDesc(i.description).description}</span>
              <span style={{ color: C.t3 }}>{money(i.amount, cur)}</span>
            </label>
          ))}
          <div style={{ textAlign: "right", fontSize: 12.5, color: C.t3, marginTop: 4 }}>
            Counts toward the stage{d ? ` (after ${d}% discount)` : ""}: <strong style={{ color: C.teal }}>{money(fee, cur)}</strong>
            {" · "}extra: <strong style={{ color: C.indigo }}>{money(r2(Number(bill.amount) - fee), cur)}</strong>
          </div>
        </div>
      )}
      {err && <Msg>{err}</Msg>}
      <div style={{ display: "flex", gap: 8 }}>
        <Btn kind="primary" disabled={busy || (!!stage && fee <= 0)} onClick={save}>{busy ? "Saving…" : "Save"}</Btn>
        <Btn disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  );
}

export default function LumpsumBills({ projectId, insts, templates, cur, onChanged }: {
  projectId: number; insts: api.Instalment[]; templates: api.BillTemplate[]; cur: string;
  /** after a change that can affect the fee stages */
  onChanged?: () => void;
}) {
  const [bills, setBills] = useState<api.Bill[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [moving, setMoving] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    setErr(null);
    return api.fetchProjectBills(projectId, "lumpsum").then(setBills).catch((e) => setErr(errText(e)));
  }, [projectId]);
  useEffect(() => { setBills(null); setCreating(false); setEditing(null); load(); }, [load]);
  const changed = () => { load(); onChanged?.(); };

  return (
    <Card title="Lump-sum bills (itemised)" right={!creating ? <Btn kind="primary" onClick={() => { setCreating(true); setEditing(null); }}>+ New lump-sum bill</Btn> : undefined}>
      <div style={{ fontSize: 12.5, color: C.t3, marginBottom: 10 }}>
        A fixed amount for listed items, e.g. additional services. Choose a fee stage and tick the items that are part of the
        project fee; the rest are extra, over and above it.
      </div>
      {creating && (
        <div style={{ marginBottom: 12 }}>
          <LumpsumForm projectId={projectId} insts={insts} templates={templates} cur={cur}
            onCancel={() => setCreating(false)} onDone={() => { setCreating(false); changed(); }} />
        </div>
      )}
      {!bills && !err && <ListSkeleton rows={2} />}
      {err && <Msg>{err}</Msg>}
      {bills && bills.length === 0 && !creating && <div style={{ fontSize: 13, color: C.t4 }}>No lump-sum bills yet.</div>}
      {bills?.map((b) => (
        <div key={b.id}>
          {editing === b.id ? (
            <div style={{ borderTop: `1px solid ${C.border}`, padding: "10px 0" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.t1, marginBottom: 8 }}>Edit {b.bill_number}</div>
              <LumpsumForm projectId={projectId} insts={insts} templates={templates} cur={b.currency ?? cur} edit={b}
                onCancel={() => setEditing(null)} onDone={() => { setEditing(null); changed(); }} />
            </div>
          ) : (
            <>
              <BillRow bill={b} cur={b.currency ?? cur} onChanged={changed} />
              {b.can_manage && b.status !== "cancelled" && (
                <div style={{ marginTop: -4, marginBottom: 6, display: "flex", gap: 14 }}>
                  {b.status === "draft" && !b.is_signed && (
                    <button type="button" onClick={() => { setEditing(b.id); setCreating(false); setMoving(null); }}
                      style={{ fontSize: 12, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
                      Edit items
                    </button>
                  )}
                  {(b.payments ?? []).length === 0 ? (
                    <button type="button" onClick={() => setMoving((v) => (v === b.id ? null : b.id))}
                      style={{ fontSize: 12, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
                      {moving === b.id ? "Close" : "Change fee stage"}
                    </button>
                  ) : (
                    <span style={{ fontSize: 12, color: C.t4 }}>Fee stage fixed — payments recorded</span>
                  )}
                </div>
              )}
              {moving === b.id && (
                <AllocatePanel bill={b} insts={insts} cur={b.currency ?? cur}
                  onCancel={() => setMoving(null)} onDone={() => { setMoving(null); changed(); }} />
              )}
            </>
          )}
        </div>
      ))}
    </Card>
  );
}
