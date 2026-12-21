"use client";
// app/bills/SignatureCard.tsx — draw, upload, replace or remove MY signature
// (drawn signatures are saved as SVG; uploads can be SVG or transparent PNG)
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import SignaturePad from "./SignaturePad";
import { Btn, Card, Field, Msg, Skeleton, errText, input } from "./ui";

const checker: CSSProperties = {
  background: "repeating-conic-gradient(#e5e7eb 0 25%, #fff 0 50%) 0 0 / 16px 16px",
  border: `1px solid ${C.border}`,
  borderRadius: 8,
  height: 120,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 10,
};

export default function SignatureCard({ onChange }: { onChange?: (s: api.MySignature) => void }) {
  const [sig, setSig] = useState<api.MySignature | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"draw" | "upload">("draw");
  const [drawn, setDrawn] = useState<string | null>(null);
  const [padKey, setPadKey] = useState(0); // remounts the pad to clear it
  const [file, setFile] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const update = (s: api.MySignature) => { setSig(s); onChange?.(s); };

  useEffect(() => {
    api.fetchMySignature().then(update).catch((e) => setErr(errText(e))).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!file) { setLocalUrl(null); return; }
    const u = URL.createObjectURL(file);
    setLocalUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const onDrawn = useCallback((svg: string | null) => setDrawn(svg), []);

  const pending: File | null =
    mode === "upload" ? file
      : drawn ? new File([drawn], "signature.svg", { type: "image/svg+xml" }) : null;

  async function save() {
    if (!pending || busy) return;
    setBusy(true); setErr(null); setOk(null);
    try {
      const s = await api.uploadMySignature(pending);
      update(s);
      setFile(null); setFileKey((k) => k + 1);
      setDrawn(null); setPadKey((k) => k + 1);
      setOk(s.has_transparency === false
        ? "Saved — but this PNG has no transparent background, so it will cover the line under it. A transparent PNG or an SVG looks better."
        : "Signature saved. Bills you sign from now on will use it.");
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  async function remove() {
    if (busy || !window.confirm("Remove your signature? Bills you already signed keep their copy.")) return;
    setBusy(true); setErr(null); setOk(null);
    try {
      await api.deleteMySignature();
      update({ has_signature: false, kind: null, data_uri: null, has_transparency: null, updated_at: null });
      setOk("Signature removed.");
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  const shown = (mode === "upload" ? localUrl : null) ?? sig?.data_uri ?? null;

  const tab = (id: "draw" | "upload", label: string) => (
    <button type="button" role="tab" aria-selected={mode === id} onClick={() => { setMode(id); setErr(null); setOk(null); }}
      style={{
        background: "none", border: "none", padding: "7px 12px", fontSize: 13, cursor: "pointer",
        fontWeight: mode === id ? 700 : 500, color: mode === id ? C.amber : C.t3,
        borderBottom: `2px solid ${mode === id ? C.amber : "transparent"}`, marginBottom: -1,
      }}>{label}</button>
  );

  return (
    <Card title="My signature" right={sig?.has_signature && sig.kind ? (
      <span style={{ fontSize: 12, color: C.t4 }}>{sig.kind.toUpperCase()}{sig.updated_at ? ` · updated ${sig.updated_at.slice(0, 10)}` : ""}</span>
    ) : undefined}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.t3, marginBottom: 4 }}>
        {mode === "upload" && localUrl ? "New file — not saved yet" : "Saved signature"}
      </div>
      {loading ? <Skeleton h={120} r={8} /> : (
        <div style={checker}>
          {shown
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={shown} alt="Signature preview" style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
            : <span style={{ fontSize: 13, color: C.t4 }}>No signature saved yet</span>}
        </div>
      )}

      <div role="tablist" style={{ display: "flex", gap: 4, borderBottom: `1px solid ${C.border}`, marginTop: 14 }}>
        {tab("draw", "Draw")}
        {tab("upload", "Upload file")}
      </div>

      <div style={{ marginTop: 12 }}>
        {mode === "draw" ? (
          <SignaturePad key={padKey} onChange={onDrawn} />
        ) : (
          <Field label="SVG or transparent PNG" htmlFor="sig-file">
            <input key={fileKey} id="sig-file" name="file" type="file" accept=".svg,.png,image/svg+xml,image/png"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={input} />
          </Field>
        )}
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 12 }}>
        <Btn kind="primary" disabled={busy || !pending} onClick={save}>
          {busy && pending ? "Saving…" : sig?.has_signature ? "Replace signature" : "Save signature"}
        </Btn>
        {sig?.has_signature && <Btn kind="danger" disabled={busy} onClick={remove}>Remove</Btn>}
      </div>
      <div style={{ fontSize: 12, color: C.t4, marginTop: 8 }}>
        {mode === "draw"
          ? "A drawn signature is saved as a crisp, transparent SVG, cropped to what you drew. "
          : "Crop it tight around the signature. "}
        It is scaled to fit the template&apos;s signature box.
        Only you can see or change it; each bill you sign keeps its own copy.
      </div>
      {err && <div style={{ marginTop: 10 }}><Msg>{err}</Msg></div>}
      {ok && <div style={{ marginTop: 10 }}><Msg kind="ok">{ok}</Msg></div>}
    </Card>
  );
}
