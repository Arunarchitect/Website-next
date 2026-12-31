"use client";
/** Worklog page: send a month's hours for approval, see the answer, get the signed PDF. */
import { useEffect, useState } from "react";
import {
  askApproval, askRevision, dayName, downloadSigned, fetchMyApprovals, monthName, rupees, withdraw, type MyApprovals,
} from "../approvalApi";
import { AskText, Btn, DeleteBtn, ErrorLine, Status, field, muted, panel, say } from "../approvalUi";

export default function MyApproval({ year, month }: { year: number; month: number }) {
  const [period, setPeriod] = useState("");
  const [data, setData] = useState<{ period: string; value: MyApprovals } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // follows the calendar, and can be changed here
  useEffect(() => setPeriod(`${year}-${String(month + 1).padStart(2, "0")}`), [year, month]);
  useEffect(() => {
    setError("");
    if (!period) return;
    let current = true;
    fetchMyApprovals(period)
      .then((value) => current && setData({ period, value }))
      .catch((e) => current && setError(say(e)));
    return () => { current = false; };
  }, [period]);

  async function run(job: () => Promise<void>) {
    setBusy(true); setError("");
    try { await job(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  }
  const reload = async () => setData({ period, value: await fetchMyApprovals(period) });
  const shown = data?.period === period ? data.value : null;
  const again = !!shown?.requests.length;

  return (
    <section style={panel} aria-label="Monthly approval">
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 13 }}>Monthly approval</strong>
        <input type="month" aria-label="Month" value={period} onChange={(e) => setPeriod(e.target.value)} style={field} />
      </div>
      {shown?.requests.map((r) => (
        <div key={r.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Status value={r.status} />
          <span>
            {r.status === "pending" && `Sent ${dayName(r.requested_at)}. Any admin can approve it.`}
            {r.status === "approved" && `${rupees(r.payable ?? 0)} approved by ${r.reviewed_by_name} on ${dayName(r.reviewed_at)}.`}
            {r.status === "returned" && `${r.reviewed_by_name}: ${r.reason}`}
            {r.changed && <span style={{ color: "#fbbf24" }}> Your hours or expenses changed after this.</span>}
            {r.revision_waiting && <span style={{ color: "#fbbf24" }}> Revision asked: “{r.revision_reason}”. Waiting for {r.reviewed_by_name || "an admin"}.</span>}
            {r.revision_reply && <span> Revision not allowed: “{r.revision_reply}”</span>}
          </span>
          {r.has_pdf && <Btn disabled={busy} onClick={() => run(() => downloadSigned(r))}>Signed PDF</Btn>}
          {r.status === "approved" && !r.revision_waiting && (
            <AskText label="Ask for a revision" placeholder="What has to change?" disabled={busy}
              onSend={(reason) => run(async () => { await askRevision(r.id, reason); await reload(); })} />
          )}
          {r.status !== "approved" && (
            <DeleteBtn question="Delete this request?" disabled={busy}
              onDelete={() => run(async () => { await withdraw(r.id); await reload(); })} />
          )}
        </div>
      ))}
      {shown?.can_ask && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} aria-label="Note"
            placeholder="Note (optional)" style={{ ...field, flex: "1 1 180px", minWidth: 0 }} />
          <Btn main disabled={busy} onClick={() => run(async () => {
            const value = await askApproval(period, note);
            setData({ period, value }); setNote("");
          })}>
            {busy ? "Sending…" : `Send ${monthName(period)} ${again ? "again" : "for approval"}`}
          </Btn>
        </div>
      )}
      {shown && !again && !shown.can_ask && <span style={muted}>Nothing to send for this month yet.</span>}
      <ErrorLine>{error}</ErrorLine>
    </section>
  );
}
