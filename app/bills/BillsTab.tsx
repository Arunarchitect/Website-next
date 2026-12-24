"use client";
// app/bills/BillsTab.tsx — project → fee calculation → instalments → bills
import { useCallback, useEffect, useState } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { DetailsFields, DetailsLine, filledDetails } from "./BillDetails";
import BillPreview from "./BillPreview";
import SignPicker from "./SignPicker";
import { Btn, Card, Field, Msg, StatusPill, errText, input, money } from "./ui";

// today's date in the user's local timezone, as YYYY-MM-DD (toISOString would give the UTC date)
const today = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};

/** "2026-12-24" → "24 Dec 2026", the way the bill prints it */
const showDate = (d: string) => {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return `${String(day).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
};

function PaymentLine({ p, billId, cur, onChanged }: {
  p: api.BillPayment; billId: number; cur: string; onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(p.paid_on);
  const [ref, setRef] = useState(p.reference ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    setBusy(true); setErr(null);
    try {
      await api.updatePayment(billId, p.id, { paid_on: date, reference: ref });
      setEditing(false); onChanged();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  return (
    <div style={{ fontSize: 12.5, color: C.t3, padding: "4px 0" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span>{money(p.amount, cur)} · {p.paid_on}{p.reference ? ` · ${p.reference}` : ""}</span>
        {!editing && <Btn onClick={() => setEditing(true)}>Edit</Btn>}
      </div>
      {editing && (
        <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "flex-end", flexWrap: "wrap" }}>
          <Field label="Date received" htmlFor={`ed-date-${p.id}`}>
            <input id={`ed-date-${p.id}`} name="paid_on" type="date" value={date} max={today()}
              onChange={(e) => setDate(e.target.value)} style={{ ...input, width: 160 }} />
          </Field>
          <Field label="Reference" htmlFor={`ed-ref-${p.id}`}>
            <input id={`ed-ref-${p.id}`} name="reference" autoComplete="off" value={ref}
              onChange={(e) => setRef(e.target.value)} style={{ ...input, width: 200 }} />
          </Field>
          <Btn kind="primary" disabled={busy || !date} onClick={save}>Save</Btn>
          <Btn disabled={busy} onClick={() => { setEditing(false); setDate(p.paid_on); setRef(p.reference ?? ""); }}>Cancel</Btn>
        </div>
      )}
      {err && <div style={{ marginTop: 6 }}><Msg>{err}</Msg></div>}
    </div>
  );
}

function SignatureLine({ bill, onChanged }: { bill: api.Bill; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [signing, setSigning] = useState(false);
  const [people, setPeople] = useState<api.Signatory[] | null>(null);

  if (bill.status === "cancelled" || bill.source === "uploaded") return null;

  async function run(fn: () => Promise<unknown>, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true); setErr(null);
    try { await fn(); setPicking(false); onChanged(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  function openPicker() {
    setPicking((v) => !v);
    if (!people && bill.organisation) {
      api.fetchSignatories(bill.organisation).then(setPeople).catch((e) => setErr(errText(e)));
    }
  }

  const when = bill.signed_at ? new Date(bill.signed_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";

  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12.5 }}>
        {bill.is_signed ? (
          <span style={{ color: C.green, fontWeight: 600 }}>✓ Signed by {bill.signer_name}{bill.has_seal ? " (with seal)" : ""} · {when}</span>
        ) : bill.signatory ? (
          <span style={{ color: C.amber }}>Awaiting signature — {bill.signatory_name}</span>
        ) : (
          <span style={{ color: C.t4 }}>No signatory</span>
        )}
        {bill.can_sign && (
          <Btn kind="primary" disabled={busy} onClick={() => setSigning((v) => !v)}>{signing ? "Close" : "Sign…"}</Btn>
        )}
        {bill.can_unsign && (
          <Btn disabled={busy} onClick={() => run(() => api.unsignBill(bill.id), "Remove the signature from this draft?")}>Remove signature</Btn>
        )}
        {bill.can_manage && !bill.is_signed && (
          <Btn disabled={busy} onClick={openPicker}>{picking ? "Close" : bill.signatory ? "Change signatory" : "Set signatory"}</Btn>
        )}
      </div>
      {signing && bill.can_sign && (
        <SignPicker bill={bill} onCancel={() => setSigning(false)} onSigned={() => { setSigning(false); onChanged(); }} />
      )}
      {picking && (
        <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "flex-end", flexWrap: "wrap" }}>
          <Field label="Who signs this bill" htmlFor={`sig-pick-${bill.id}`}>
            <select id={`sig-pick-${bill.id}`} name="signatory" disabled={busy || !people}
              value={bill.signatory ?? ""}
              onChange={(e) => run(() => api.setSignatory(bill.id, e.target.value ? Number(e.target.value) : null))}
              style={{ ...input, width: 280 }}>
              <option value="">{people ? "No signatory" : "Loading…"}</option>
              {(people ?? []).map((u) => (
                <option key={u.id} value={u.id}>{u.name}{u.has_signature ? "" : " (no signature uploaded)"}</option>
              ))}
            </select>
          </Field>
        </div>
      )}
      {err && <div style={{ marginTop: 6 }}><Msg>{err}</Msg></div>}
    </div>
  );
}

// the note printed on the bill: own text, or automatic (how it relates to the fee)
function NoteLine({ bill, onChanged }: { bill: api.Bill; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(bill.print_note ?? "");
  const [auto, setAuto] = useState(bill.auto_note ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const editable = bill.can_manage && bill.status !== "cancelled";
  const note = bill.note_text ?? "";
  if (!note && !editable) return null;

  async function save() {
    setBusy(true); setErr(null);
    try { await api.setBillNote(bill.id, { print_note: text, auto_note: auto }); setOpen(false); onChanged(); }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }
  const link = { fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 } as const;

  return (
    <div style={{ fontSize: 12.5, color: C.t3, marginTop: 4 }}>
      {!open && (
        <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
          <span style={{ fontStyle: "italic", flex: 1 }}>
            {note || <span style={{ color: C.t4 }}>No note printed.</span>}
            {note && !(bill.print_note ?? "").trim() && <span style={{ marginLeft: 6, fontSize: 10.5, fontStyle: "normal", color: C.t4 }}>(automatic)</span>}
          </span>
          {editable && (
            <button type="button" style={link} onClick={() => { setText(bill.print_note ?? ""); setAuto(bill.auto_note ?? true); setOpen(true); }}>
              edit note
            </button>
          )}
        </div>
      )}
      {open && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10 }}>
          <label htmlFor={`note-${bill.id}`} style={{ fontSize: 12, color: C.t2, fontWeight: 600 }}>Note printed on the bill</label>
          <textarea id={`note-${bill.id}`} name="print_note" rows={3} maxLength={2000} value={text}
            placeholder={auto ? "Leave empty for the automatic note (e.g. “will be adjusted against Stage 2”)" : "Leave empty for no note"}
            onChange={(e) => setText(e.target.value)} style={{ ...input, fontSize: 13, resize: "vertical" }} />
          <label style={{ fontSize: 12.5 }}>
            <input type="checkbox" name="auto_note" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> When empty, print the automatic note
          </label>
          {bill.template_has_note_box === false && (
            <span style={{ fontSize: 12, color: C.amber }}>
              This bill&apos;s template has no note box (id=&quot;note&quot;) or {"{{bill_note}}"} — the note won&apos;t show on the PDF.
            </span>
          )}
          {bill.is_signed && <span style={{ fontSize: 12, color: C.t4 }}>The PDF is re-rendered with the new note; the signature stays.</span>}
          {err && <Msg>{err}</Msg>}
          <div style={{ display: "flex", gap: 8 }}>
            <Btn kind="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save note"}</Btn>
            <Btn disabled={busy} onClick={() => setOpen(false)}>Cancel</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

export function BillRow({ bill, cur, onChanged }: { bill: api.Bill; cur: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [amt, setAmt] = useState("");
  const [ref, setRef] = useState("");
  const [paidOn, setPaidOn] = useState(today());
  const [preview, setPreview] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [newNum, setNewNum] = useState("");
  const [dating, setDating] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [tplOpen, setTplOpen] = useState(false);
  const [tpls, setTpls] = useState<api.BillTemplate[] | null>(null);
  const [tplPick, setTplPick] = useState("");
  const num = bill.bill_number ?? bill.number ?? `Bill ${bill.id}`;
  const canRename = bill.status === "draft" && !bill.is_signed;
  // changes whenever the PDF may have changed, so an open preview reloads
  const pdfVersion = `${bill.status}|${bill.signed_at ?? ""}|${bill.amount}|${bill.bill_number}|${bill.bill_date ?? ""}|${bill.note_text ?? ""}|${bill.template ?? ""}|${bill.heading ?? ""}|${bill.client_salutation ?? ""}|${bill.client_address ?? ""}`;
  function openTemplates() {
    setTplPick(bill.template ? String(bill.template) : "");
    setTplOpen(true);
    if (!tpls && bill.organisation)
      api.fetchTemplates(bill.organisation).then((l) => setTpls(l.filter((t) => t.is_active !== false))).catch((e) => setErr(errText(e)));
  }

  async function run(fn: () => Promise<unknown>, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true); setErr(null);
    try { await fn(); onChanged(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }
  const saveDate = (d: string) => run(async () => { await api.setBillDate(bill.id, d); setDating(false); });

  return (
    <div style={{ borderTop: `1px solid ${C.border}`, padding: "10px 0" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {renaming ? (
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input aria-label="Bill number" name="bill_number" autoFocus autoComplete="off" value={newNum}
              onChange={(e) => setNewNum(e.target.value)} maxLength={60}
              onKeyDown={(e) => {
                if (e.key === "Escape") setRenaming(false);
                if (e.key === "Enter" && newNum.trim() && newNum.trim() !== num)
                  run(async () => { await api.renameBill(bill.id, newNum.trim()); setRenaming(false); });
              }}
              style={{ ...input, width: 200, padding: "4px 8px", fontSize: 13 }} />
            <Btn kind="primary" disabled={busy || !newNum.trim() || newNum.trim() === num}
              onClick={() => run(async () => { await api.renameBill(bill.id, newNum.trim()); setRenaming(false); })}>Save</Btn>
            <Btn disabled={busy} onClick={() => setRenaming(false)}>Cancel</Btn>
          </span>
        ) : (
          <>
            <strong style={{ fontSize: 13, color: C.t1 }}>{num}</strong>
            {canRename && (
              <button type="button" title="Change bill number" onClick={() => { setNewNum(String(num)); setRenaming(true); }}
                style={{ fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
                edit no.
              </button>
            )}
          </>
        )}
        <StatusPill status={bill.status} />
        <span style={{ fontSize: 13, color: C.t2 }}>{money(bill.amount, cur)}</span>
        {dating ? (
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input aria-label="Bill date" name="bill_date" type="date" autoFocus value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setDating(false);
                if (e.key === "Enter" && newDate && newDate !== bill.bill_date) saveDate(newDate);
              }}
              style={{ ...input, width: 150, padding: "4px 8px", fontSize: 13 }} />
            <Btn kind="primary" disabled={busy || !newDate || newDate === bill.bill_date} onClick={() => saveDate(newDate)}>Save</Btn>
            {bill.bill_date !== today() && <Btn disabled={busy} onClick={() => saveDate(today())}>Use today</Btn>}
            <Btn disabled={busy} onClick={() => setDating(false)}>Cancel</Btn>
          </span>
        ) : bill.bill_date ? (
          <span style={{ fontSize: 12, color: C.t3, display: "inline-flex", gap: 6, alignItems: "baseline" }}>
            Dated {showDate(bill.bill_date)}
            {canRename && bill.source !== "uploaded" && (
              <button type="button" title="Change the date printed on the bill" onClick={() => { setNewDate(bill.bill_date!); setDating(true); }}
                style={{ fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
                edit date
              </button>
            )}
          </span>
        ) : null}
        {bill.paid_amount !== undefined && <span style={{ fontSize: 12, color: C.t3 }}>Paid {money(bill.paid_amount, cur)}</span>}
        <span style={{ flex: 1 }} />
        <Btn disabled={busy} onClick={() => setPreview((v) => !v)}>{preview ? "Hide preview" : "Preview"}</Btn>
        <Btn disabled={busy} onClick={() => run(() => api.downloadBill(bill.id, String(num)))}>Download</Btn>
        {bill.can_manage && bill.source === "generated" && bill.status !== "cancelled" && (
          <Btn disabled={busy} title="Render the PDF again from its template (keeps the signature)"
            onClick={() => run(() => api.regenerateBill(bill.id))}>Regenerate PDF</Btn>
        )}
        {bill.status === "draft" && (
          <Btn disabled={busy || (!!bill.signatory && !bill.is_signed)}
            title={bill.signatory && !bill.is_signed ? `Waiting for ${bill.signatory_name}'s signature` : undefined}
            onClick={() => run(() => api.issueBill(bill.id))}>Issue</Btn>
        )}
        {bill.status !== "draft" && bill.status !== "cancelled" && (
          <Btn disabled={busy} onClick={() => setPaying((v) => !v)}>Record payment</Btn>
        )}
        {bill.status !== "cancelled" && (
          <Btn kind="danger" disabled={busy} onClick={() => run(() => api.cancelBill(bill.id), "Cancel this bill? Its invoiced amount is reversed.")}>Cancel</Btn>
        )}
        <Btn kind="danger" disabled={busy} onClick={() => run(() => api.deleteBill(bill.id), "Delete this bill and its PDF?")}>Delete</Btn>
      </div>

      {bill.kind === "lumpsum" && (
        <div style={{ fontSize: 12.5, color: C.t3, marginTop: 4 }}>
          <span style={{ fontWeight: 700, color: C.t2 }}>{bill.title || "Lump-sum"}</span>
          {bill.adjusts_fee ? (
            <span style={{ marginLeft: 8, fontSize: 11.5 }}>
              <span style={{ color: C.teal, fontWeight: 700 }}>{money(bill.fee_amount, cur)} in fee</span>
              {Number(bill.extra_amount) > 0 && <> · <span style={{ color: C.indigo, fontWeight: 700 }}>{money(bill.extra_amount, cur)} extra</span></>}
            </span>
          ) : (
            <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, borderRadius: 5, padding: "1px 7px", color: C.indigo, background: C.indigoBg }}>
              extra — over and above the fee
            </span>
          )}
          {(bill.items ?? []).map((it, i) => (
            <div key={it.id ?? i} style={{ display: "flex", gap: 10, paddingLeft: 4 }}>
              <span style={{ flex: 1 }}>
                {i + 1}. {it.description.split("\n")[0]}{Number(it.quantity) !== 1 || it.unit ? ` (${Number(it.quantity)}${it.unit ? " " + it.unit : ""} × ${money(it.rate, cur)})` : ""}
                {bill.adjusts_fee && (
                  <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, color: it.adjust_fee ? C.teal : C.indigo }}>
                    {it.adjust_fee ? "in fee" : "extra"}
                  </span>
                )}
                {it.description.includes("\n") && (
                  <span style={{ display: "block", fontSize: 11, color: C.t4, paddingLeft: 14 }}>
                    {it.description.split("\n").slice(1).join(" ")}
                  </span>
                )}
              </span>
              <span>{money(it.amount, cur)}</span>
            </div>
          ))}
          {Number(bill.discount_percentage) > 0 && (
            <div style={{ display: "flex", gap: 10, paddingLeft: 4, color: C.red }}>
              <span style={{ flex: 1 }}>Less: discount ({Number(bill.discount_percentage)}%)</span>
              <span>− {money(bill.discount_amount, cur)}</span>
            </div>
          )}
        </div>
      )}
      {bill.can_manage && bill.source === "generated" && bill.status !== "cancelled" && (
        <div style={{ fontSize: 12.5, color: C.t3, marginTop: 4, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {!tplOpen ? (
            <>
              <span>Template: <strong style={{ color: C.t2 }}>{bill.template_name || "—"}</strong></span>
              <button type="button" onClick={openTemplates}
                style={{ fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
                change template
              </button>
            </>
          ) : (
            <>
              <label htmlFor={`tpl-${bill.id}`}>Template</label>
              <select id={`tpl-${bill.id}`} name="template" value={tplPick} onChange={(e) => setTplPick(e.target.value)}
                style={{ ...input, width: 260, padding: "4px 8px", fontSize: 13 }}>
                {!tpls && <option value={tplPick}>Loading…</option>}
                {(tpls ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <Btn kind="primary" disabled={busy || !tplPick || Number(tplPick) === bill.template}
                onClick={() => run(async () => { await api.regenerateBill(bill.id, Number(tplPick)); setTplOpen(false); })}>
                Use this template
              </Btn>
              <Btn disabled={busy} onClick={() => setTplOpen(false)}>Cancel</Btn>
              {bill.is_signed && <span style={{ color: C.t4 }}>The signature stays; the new template needs a signature box.</span>}
            </>
          )}
        </div>
      )}
      <DetailsLine bill={bill} onChanged={onChanged} />
      <NoteLine bill={bill} onChanged={onChanged} />
      <SignatureLine bill={bill} onChanged={onChanged} />
      {preview && <BillPreview billId={bill.id} version={pdfVersion} />}

      {(bill.payments ?? []).length > 0 && (
        <div style={{ marginTop: 6 }}>
          {(bill.payments ?? []).map((p) => (
            <PaymentLine key={p.id} p={p} billId={bill.id} cur={cur} onChanged={onChanged} />
          ))}
        </div>
      )}

      {paying && (
        <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
          <Field label="Amount received" htmlFor={`pay-amt-${bill.id}`}>
            <input id={`pay-amt-${bill.id}`} name="amount" type="number" min="0" step="any" value={amt}
              onChange={(e) => setAmt(e.target.value)} style={{ ...input, width: 150 }} />
          </Field>
          <Field label="Date received" htmlFor={`pay-date-${bill.id}`}>
            <input id={`pay-date-${bill.id}`} name="paid_on" type="date" value={paidOn} max={today()}
              onChange={(e) => setPaidOn(e.target.value)} style={{ ...input, width: 160 }} />
          </Field>
          <Field label="Reference (optional)" htmlFor={`pay-ref-${bill.id}`}>
            <input id={`pay-ref-${bill.id}`} name="reference" autoComplete="off" value={ref}
              onChange={(e) => setRef(e.target.value)} style={{ ...input, width: 200 }} />
          </Field>
          <Btn kind="primary" disabled={busy || !Number(amt)} onClick={() =>
            run(async () => {
              await api.recordPayment(bill.id, { amount: amt, paid_on: paidOn || undefined, reference: ref || undefined });
              setPaying(false); setAmt(""); setRef(""); setPaidOn(today());
            })}>
            Save payment
          </Btn>
        </div>
      )}
      {err && <div style={{ marginTop: 8 }}><Msg>{err}</Msg></div>}
    </div>
  );
}

function NewBillForm({ inst, templates, onDone }: { inst: api.Instalment; templates: api.BillTemplate[]; onDone: () => void }) {
  const [mode, setMode] = useState<"template" | "upload">(templates.length ? "template" : "upload");
  const [tpl, setTpl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [amount, setAmount] = useState("");
  const [issue, setIssue] = useState(true);
  const [billNo, setBillNo] = useState("");
  const [details, setDetails] = useState<api.BillDetails>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = `nb-${inst.id}`;

  async function submit() {
    if (mode === "template" && !tpl) return setErr("Pick a template.");
    if (mode === "upload" && !file) return setErr("Choose a PDF to upload.");
    const fd = new FormData();
    fd.append("instalment", String(inst.id));
    if (mode === "template") fd.append("template", tpl); else fd.append("pdf_file", file!);
    if (amount.trim()) fd.append("amount", amount.trim());
    fd.append("issue", issue ? "true" : "false");
    if (billNo.trim()) fd.append("bill_number", billNo.trim());
    if (mode === "template") Object.entries(filledDetails(details)).forEach(([k, v]) => fd.append(k, v));
    setBusy(true); setErr(null);
    try { await api.createBill(fd); onDone(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  return (
    <div style={{ background: C.surface, borderRadius: 9, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 14, fontSize: 13 }}>
        <label><input type="radio" name={`${id}-mode`} checked={mode === "template"} onChange={() => setMode("template")} /> From template</label>
        <label><input type="radio" name={`${id}-mode`} checked={mode === "upload"} onChange={() => setMode("upload")} /> Upload my own PDF</label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
        {mode === "template" ? (
          <Field label="Template" htmlFor={`${id}-tpl`}>
            <select id={`${id}-tpl`} name="template" value={tpl} onChange={(e) => setTpl(e.target.value)} style={input}>
              <option value="">Select…</option>
              {templates.filter((t) => t.is_active !== false).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="PDF file" htmlFor={`${id}-pdf`}>
            <input id={`${id}-pdf`} name="pdf_file" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={input} />
          </Field>
        )}
        <Field label="Amount (blank = full remaining)" htmlFor={`${id}-amt`}>
          <input id={`${id}-amt`} name="amount" type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} style={input} />
        </Field>
        <Field label="Bill number (blank = next automatic)" htmlFor={`${id}-no`}>
          <input id={`${id}-no`} name="bill_number" autoComplete="off" maxLength={60} placeholder="e.g. SK/2026-27/014"
            value={billNo} onChange={(e) => setBillNo(e.target.value)} style={input} />
        </Field>
      </div>
      {mode === "template" && <DetailsFields id={id} value={details} onChange={setDetails} clientHint="Empty = same as this project's last bill" />}
      <label style={{ fontSize: 13 }}><input type="checkbox" name="issue" checked={issue} onChange={(e) => setIssue(e.target.checked)} /> Issue now (shows to the client)</label>
      {err && <Msg>{err}</Msg>}
      <div><Btn kind="primary" disabled={busy} onClick={submit}>{busy ? "Creating…" : "Create bill"}</Btn></div>
    </div>
  );
}

export function InstalmentBlock({ inst, cur, templates, onChanged }: {
  inst: api.Instalment; cur: string; templates: api.BillTemplate[]; onChanged?: () => void;
}) {
  const [bills, setBills] = useState<api.Bill[]>([]);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.fetchBills(inst.id).then(setBills).catch((e) => setErr(errText(e)));
  }, [inst.id]);
  useEffect(load, [load]);
  const changed = () => { load(); onChanged?.(); };

  const label = inst.stage_name_snapshot ?? inst.stage_name ?? inst.name ?? inst.label ?? `Instalment ${inst.id}`;
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: "12px 14px" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 13.5, color: C.t1 }}>{label}</strong>
        {inst.status && <StatusPill status={inst.status} />}
        <span style={{ fontSize: 12.5, color: C.t3 }}>
          {money(inst.amount, cur)} · Invoiced {money(inst.invoiced_amount, cur)} · Paid {money(inst.paid_amount, cur)}
        </span>
        <span style={{ flex: 1 }} />
        <Btn onClick={() => setOpen((v) => !v)}>{open ? "Close" : "New bill"}</Btn>
      </div>
      {open && <div style={{ marginTop: 10 }}><NewBillForm inst={inst} templates={templates} onDone={() => { setOpen(false); changed(); }} /></div>}
      {err && <div style={{ marginTop: 8 }}><Msg>{err}</Msg></div>}
      {bills.length === 0 && !err && <div style={{ fontSize: 12.5, color: C.t4, marginTop: 8 }}>No bills yet. Create one to invoice this instalment.</div>}
      {bills.map((b) => <BillRow key={b.id} bill={b} cur={cur} onChanged={changed} />)}
    </div>
  );
}

// Legacy standalone tab (the hub now uses ProjectFeesTab, which reuses InstalmentBlock).
export default function BillsTab({ orgId }: { orgId: number }) {
  const [projects, setProjects] = useState<api.Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [calcs, setCalcs] = useState<api.FeeCalc[]>([]);
  const [templates, setTemplates] = useState<api.BillTemplate[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setProjectId(""); setCalcs([]);
    api.fetchOrgProjects(orgId).then(setProjects).catch((e) => setErr(errText(e)));
    api.fetchTemplates(orgId).then(setTemplates).catch(() => setTemplates([]));
  }, [orgId]);

  const loadCalcs = useCallback(() => {
    if (!projectId) return setCalcs([]);
    setLoading(true); setErr(null);
    api.fetchProjectFeeCalcs(Number(projectId)).then(setCalcs).catch((e) => setErr(errText(e))).finally(() => setLoading(false));
  }, [projectId]);
  useEffect(loadCalcs, [loadCalcs]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Card>
        <Field label="Project" htmlFor="bills-project">
          <select id="bills-project" name="project" value={projectId} onChange={(e) => setProjectId(e.target.value)} style={input}>
            <option value="">Select a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      </Card>
      {err && <Msg>{err}</Msg>}
      {loading && <Card><span style={{ fontSize: 13, color: C.t3 }}>Loading fee calculations…</span></Card>}
      {projectId && !loading && !err && calcs.length === 0 && (
        <Card><span style={{ fontSize: 13, color: C.t3 }}>This project has no fee calculation yet.</span></Card>
      )}
      {calcs.map((c) => (
        <Card key={c.id} title={c.name ?? `Fee calculation ${c.id}`}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {(c.instalments ?? []).length === 0 && (
              <div style={{ fontSize: 13, color: C.t3 }}>
                This fee calculation has no payment stages (instalments) yet, so there is nothing to bill.
              </div>
            )}
            {(c.instalments ?? []).map((i) => (
              <InstalmentBlock key={i.id} inst={i} cur={c.currency ?? "INR"} templates={templates} onChanged={loadCalcs} />
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}