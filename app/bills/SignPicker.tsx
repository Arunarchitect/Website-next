"use client";
// app/bills/SignPicker.tsx — choose which of my signatures (and optionally a seal) to sign a bill with.
import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { Btn, Msg, Skeleton, errText } from "./ui";

const thumb = (selected: boolean): CSSProperties => ({
  width: 150, height: 74, display: "flex", alignItems: "center", justifyContent: "center", padding: 6, cursor: "pointer",
  background: "repeating-conic-gradient(#eef0f3 0 25%, #fff 0 50%) 0 0 / 12px 12px",
  border: `2px solid ${selected ? C.amber : C.border}`, borderRadius: 8,
});

export default function SignPicker({ bill, onSigned, onCancel }: {
  bill: api.Bill & { template_has_seal_box?: boolean };
  onSigned: () => void;
  onCancel: () => void;
}) {
  const [list, setList] = useState<api.SignatureAsset[] | null>(null);
  const [sig, setSig] = useState<number | null>(null);
  const [seal, setSeal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sealBox = !!bill.template_has_seal_box;

  useEffect(() => {
    api.fetchMySignatures().then((l) => {
      setList(l);
      const s = l.filter((x) => x.role === "signature");
      setSig((s.find((x) => x.is_default) ?? s[0])?.id ?? null);
      const se = l.filter((x) => x.role === "seal");
      setSeal(sealBox ? ((se.find((x) => x.is_default) ?? null)?.id ?? null) : null);
    }).catch((e) => setErr(errText(e)));
  }, [sealBox]);

  async function sign() {
    setBusy(true); setErr(null);
    try { await api.signBill(bill.id, { signature: sig, seal }); onSigned(); }
    catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  }

  const sigs = (list ?? []).filter((s) => s.role === "signature");
  const seals = (list ?? []).filter((s) => s.role === "seal");
  const label: CSSProperties = { fontSize: 12, fontWeight: 700, color: C.t3, margin: "2px 0 6px" };

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, marginTop: 8, display: "flex", flexDirection: "column", gap: 10 }}>
      {!list && !err && <Skeleton h={74} r={8} />}
      {list && sigs.length === 0 && (
        <Msg>You have no signature yet. <Link href="/bills/sign" style={{ color: C.amber, fontWeight: 600 }}>Add one</Link> first.</Msg>
      )}
      {sigs.length > 0 && (
        <div>
          <div style={label}>Signature</div>
          <div role="radiogroup" aria-label="Signature" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {sigs.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={sig === s.id} title={s.name}
                onClick={() => setSig(s.id)} style={{ background: "none", border: "none", padding: 0, textAlign: "center" }}>
                <div style={thumb(sig === s.id)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.data_uri} alt={s.name} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                </div>
                <div style={{ fontSize: 11.5, color: sig === s.id ? C.amber : C.t3, marginTop: 3, fontWeight: sig === s.id ? 700 : 400 }}>{s.name}</div>
              </button>
            ))}
          </div>
        </div>
      )}
      {list && sigs.length > 0 && (
        <div>
          <div style={label}>Seal</div>
          {!sealBox ? (
            <div style={{ fontSize: 12, color: C.t4 }}>
              This bill&apos;s template has no seal box (a rectangle with id=&quot;seal&quot;), so no separate seal can be added.
              A signature with the seal drawn in it still works.
            </div>
          ) : (
            <div role="radiogroup" aria-label="Seal" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" role="radio" aria-checked={seal === null} onClick={() => setSeal(null)}
                style={{ background: "none", border: "none", padding: 0, textAlign: "center" }}>
                <div style={{ ...thumb(seal === null), width: 90, color: C.t4, fontSize: 12 }}>No seal</div>
              </button>
              {seals.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={seal === s.id} title={s.name}
                  onClick={() => setSeal(s.id)} style={{ background: "none", border: "none", padding: 0, textAlign: "center" }}>
                  <div style={{ ...thumb(seal === s.id), width: 90 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.data_uri} alt={s.name} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                  </div>
                  <div style={{ fontSize: 11.5, color: seal === s.id ? C.amber : C.t3, marginTop: 3, fontWeight: seal === s.id ? 700 : 400 }}>{s.name}</div>
                </button>
              ))}
              {seals.length === 0 && <span style={{ fontSize: 12, color: C.t4, alignSelf: "center" }}>No seals yet — add one on the signature page.</span>}
            </div>
          )}
        </div>
      )}
      {err && <Msg>{err}</Msg>}
      <div style={{ display: "flex", gap: 8 }}>
        <Btn kind="primary" disabled={busy || !sig} onClick={sign}>{busy ? "Signing…" : `Sign ${bill.bill_number ?? ""}`}</Btn>
        <Btn disabled={busy} onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  );
}
