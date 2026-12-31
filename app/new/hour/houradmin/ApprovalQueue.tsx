"use client";
/** Manager page: months waiting for an admin's approval. Shows nothing to others. */
import { useCallback, useEffect, useState } from "react";
import {
  approve, dayName, deleteSigned, downloadSigned, fetchApprovalQueue, fetchApprovalReport, keepSigned, monthName, rupees,
  sendBack, type AnsweredApproval, type WaitingApproval,
} from "../approvalApi";
import { AskText, Btn, DeleteBtn, ErrorLine, Status, field, muted, panel, say } from "../approvalUi";
import { generateWorklogPDF } from "../hournormal/WorklogPDFReport";
import SignaturePicker, { toPdfSignature, type SignChoice } from "../SignaturePicker";

function lastDay(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
}

function Request({ item, myName, onDone }: { item: WaitingApproval; myName?: string; onDone: () => void }) {
  const [mode, setMode] = useState<"" | "approve" | "return">("");
  const [choice, setChoice] = useState<SignChoice | null>(null);
  const [rate, setRate] = useState(item.hourly_rate > 0 ? String(item.hourly_rate) : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const value = Number(rate);
  const { minutes, pending_expenses } = item.totals;
  const payable = (minutes / 60) * (value || 0) + pending_expenses;

  async function run(job: () => Promise<void>) {
    setBusy(true); setError("");
    try { await job(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  }
  async function draw(sign: SignChoice | null) {
    if (!(value > 0)) throw new Error("Enter the hourly rate.");
    const report = await fetchApprovalReport(item.id);
    const blob = await generateWorklogPDF({
      logs: report.logs, expenses: report.expenses, includeExpenses: true,
      dateFrom: `${item.month}-01`, dateTo: lastDay(item.month),
      hourlyRate: value, employeeName: report.member.name, asBlob: true,
      signature: sign ? await toPdfSignature(sign) : undefined,
    });
    return { blob: blob as Blob, version: report.version };
  }
  const preview = () => run(async () => {
    const tab = window.open("", "_blank"); // opened first, or the browser blocks it
    try {
      const url = URL.createObjectURL((await draw(null)).blob);
      if (tab) tab.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { tab?.close(); throw e; }
  });
  const sign = () => run(async () => {
    const { blob, version } = await draw(choice);
    await approve(item.id, version, value, blob);
    onDone();
  });

  return (
    <div style={{ borderTop: "1px solid rgba(255,255,255,0.07)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong>{item.member_name}, {monthName(item.month)}</strong>
        <span style={muted}>sent {dayName(item.requested_at)}</span>
      </div>
      <div>
        {Math.floor(minutes / 60)}h {minutes % 60}m × ₹{value || "?"} + {rupees(pending_expenses)} pending expenses = <strong>{rupees(payable)}</strong>
      </div>
      {item.note && <div style={muted}>“{item.note}”</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Btn disabled={busy} onClick={preview}>View PDF</Btn>
        <Btn main={mode !== "return"} disabled={busy} aria-expanded={mode === "approve"} onClick={() => setMode(mode === "approve" ? "" : "approve")}>Approve</Btn>
        <Btn disabled={busy} aria-expanded={mode === "return"} onClick={() => setMode(mode === "return" ? "" : "return")}>Send back</Btn>
      </div>
      {mode === "approve" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 340 }}>
          <label style={muted}>
            Hourly rate (₹)
            <input type="number" min={1} step="0.01" value={rate} onChange={(e) => setRate(e.target.value)}
              style={{ ...field, display: "block", width: "100%", marginTop: 4 }} />
          </label>
          <SignaturePicker myName={myName} onChange={setChoice} />
          <div><Btn main disabled={busy || !choice} onClick={sign}>{busy ? "Signing…" : `Sign and approve ${rupees(payable)}`}</Btn></div>
          {!choice && <span style={muted}>Choose your signature to approve.</span>}
        </div>
      )}
      {mode === "return" && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} aria-label="What has to be corrected"
            placeholder="What has to be corrected?" style={{ ...field, flex: "1 1 220px", minWidth: 0 }} />
          <Btn main disabled={busy || !reason.trim()} onClick={() => run(async () => { await sendBack(item.id, reason); onDone(); })}>Send back</Btn>
        </div>
      )}
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}

/** An answered month. The admin who signed it may delete it or refuse a revision. */
function Answered({ item, onDone }: { item: AnsweredApproval; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(job: () => Promise<unknown>, done = true) {
    setBusy(true); setError("");
    try { await job(); if (done) onDone(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  }
  return (
    <div style={{ borderTop: "1px solid rgba(255,255,255,0.07)", paddingTop: 10, marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <Status value={item.status} />
        <span>
          {item.member_name}, {monthName(item.month)}
          <span style={muted}> by {item.reviewed_by_name} on {dayName(item.reviewed_at)}{item.reason && `: ${item.reason}`}</span>
        </span>
      </div>
      {item.revision_waiting && <div style={{ color: "#fbbf24" }}>Wants to change it: “{item.revision_reason}”</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {item.has_pdf && <Btn disabled={busy} onClick={() => run(() => downloadSigned(item), false)}>Signed PDF</Btn>}
        {item.can_delete && (
          <DeleteBtn label={item.revision_waiting ? "Allow: delete the signed one" : "Delete"} disabled={busy}
            question="The signed PDF is deleted for good. Continue?" onDelete={() => run(() => deleteSigned(item.id))} />
        )}
        {item.revision_waiting && item.can_delete && (
          <AskText label="Don't allow" placeholder="Why does it stay as it is?" disabled={busy}
            onSend={(reply) => run(() => keepSigned(item.id, reply))} />
        )}
        {item.revision_waiting && !item.can_delete && <span style={muted}>Only {item.reviewed_by_name}, who signed it, can allow this.</span>}
      </div>
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}

export default function ApprovalQueue({ myName }: { myName?: string }) {
  const [waiting, setWaiting] = useState<WaitingApproval[]>([]);
  const [revisions, setRevisions] = useState<AnsweredApproval[]>([]);
  const [answered, setAnswered] = useState<AnsweredApproval[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(
    () => fetchApprovalQueue().then((q) => { setWaiting(q.waiting); setRevisions(q.revisions ?? []); setAnswered(q.answered); setError(""); }).catch((e) => setError(say(e))),
    [],
  );
  useEffect(() => { load(); }, [load]);

  if (!waiting.length && !revisions.length && !answered.length && !error) return null;
  return (
    <section style={panel} aria-label="Approvals">
      <strong style={{ fontSize: 13 }}>
        {waiting.length ? `Waiting for approval (${waiting.length})` : "Approvals: nothing new to approve"}
      </strong>
      {waiting.map((w) => <Request key={w.id} item={w} myName={myName} onDone={load} />)}
      {revisions.length > 0 && (
        <div>
          <strong style={{ fontSize: 13 }}>Revision asked ({revisions.length})</strong>
          {revisions.map((a) => <Answered key={a.id} item={a} onDone={load} />)}
        </div>
      )}
      {answered.length > 0 && (
        <details>
          <summary style={{ ...muted, cursor: "pointer" }}>Recently answered</summary>
          {answered.map((a) => <Answered key={a.id} item={a} onDone={load} />)}
        </details>
      )}
      <ErrorLine>{error}</ErrorLine>
    </section>
  );
}
