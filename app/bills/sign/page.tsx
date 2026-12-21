"use client";
// app/bills/sign/page.tsx — for ANY signed-in user: manage my signature and
// sign the bills where I've been chosen as the signatory.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { C } from "../../feecalc/feeCalcTypes";
import * as api from "../billsApi";
import BillPreview from "../BillPreview";
import SignatureCard from "../SignatureCard";
import { Btn, Card, ListSkeleton, Msg, StatusPill, errText, money } from "../ui";

function ToSignRow({ bill, hasSignature, onDone }: { bill: api.Bill; hasSignature: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const num = bill.bill_number ?? `Bill ${bill.id}`;

  async function run(fn: () => Promise<unknown>, after = false) {
    setBusy(true); setErr(null);
    try { await fn(); if (after) onDone(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  return (
    <div style={{ borderTop: `1px solid ${C.border}`, padding: "10px 0" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 13, color: C.t1 }}>{num}</strong>
        <StatusPill status={bill.status} />
        <span style={{ fontSize: 13, color: C.t2 }}>{money(bill.amount, bill.currency ?? "INR")}</span>
        <span style={{ fontSize: 12.5, color: C.t3 }}>
          {[bill.project_name, bill.stage_name, bill.bill_date].filter(Boolean).join(" · ")}
        </span>
        <span style={{ flex: 1 }} />
        <Btn disabled={busy} onClick={() => setPreview((v) => !v)}>{preview ? "Hide preview" : "Preview"}</Btn>
        <Btn kind="primary" disabled={busy || !hasSignature}
          title={hasSignature ? undefined : "Upload your signature first"}
          onClick={() => {
            if (window.confirm(`Sign ${num} for ${money(bill.amount, bill.currency ?? "INR")}?`)) run(() => api.signBill(bill.id), true);
          }}>
          {busy ? "Signing…" : "Sign"}
        </Btn>
      </div>
      {preview && <BillPreview billId={bill.id} version={bill.status} />}
      {err && <div style={{ marginTop: 8 }}><Msg>{err}</Msg></div>}
    </div>
  );
}

export default function SignPage() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [hasSig, setHasSig] = useState(false);
  const [bills, setBills] = useState<api.Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    setErr(null);
    return api.fetchToSign().then(setBills).catch((e) => setErr(errText(e))).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const has = !!localStorage.getItem("access");
    setSignedIn(has);
    setReady(true);
    if (has) load();
  }, [load]);

  if (!ready) return null;
  if (!signedIn) {
    return (
      <div style={{ maxWidth: 420, margin: "80px auto", textAlign: "center" }}>
        <h2 style={{ color: C.t1 }}>Sign in required</h2>
        <Link href="/auth/login" style={{ color: C.amber, fontWeight: 600 }}>Go to login</Link>
      </div>
    );
  }

  return (
    <div style={{ background: "#f9fafb", minHeight: "100vh", padding: "22px 20px 60px", fontFamily: "'Inter', system-ui, sans-serif" }}>
      <div style={{ maxWidth: 860, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: C.t1, margin: 0 }}>Signature &amp; signing</h1>
          <Link href="/bills" style={{ fontSize: 13, color: C.t3 }}>← Billing</Link>
        </div>

        <SignatureCard onChange={(s) => setHasSig(s.has_signature)} />

        <Card title="Waiting for your signature" right={<Btn onClick={() => { setLoading(true); load(); }}>Refresh</Btn>}>
          {loading && <ListSkeleton rows={2} />}
          {err && <Msg>{err}</Msg>}
          {!loading && !err && bills.length === 0 && (
            <div style={{ fontSize: 13, color: C.t4 }}>Nothing to sign right now.</div>
          )}
          {!loading && !hasSig && bills.length > 0 && (
            <div style={{ marginBottom: 8 }}><Msg>Upload your signature above before signing.</Msg></div>
          )}
          {!loading && bills.map((b) => (
            <ToSignRow key={b.id} bill={b} hasSignature={hasSig} onDone={load} />
          ))}
        </Card>
      </div>
    </div>
  );
}
