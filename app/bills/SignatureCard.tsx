"use client";
// app/bills/SignatureCard.tsx — manage MY signatures and seals (as many as needed).
//   • Signature: goes in a template's id="signature" box — a plain sign, or sign + seal in one SVG.
//   • Seal: goes in the template's id="seal" box (optional, picked when signing).
// One default of each. Draw (saved as SVG) or upload SVG / transparent PNG.
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import SignaturePad from "./SignaturePad";
import { Btn, Card, Field, ListSkeleton, Msg, errText, input } from "./ui";

const checker: CSSProperties = {
  background: "repeating-conic-gradient(#e5e7eb 0 25%, #fff 0 50%) 0 0 / 14px 14px",
  border: `1px solid ${C.border}`,
  borderRadius: 8,
  height: 96,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 8,
};
const link: CSSProperties = {
  fontSize: 12, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0,
};
type Role = "signature" | "seal";
const ROLE_LABEL: Record<Role, string> = { signature: "Signature", seal: "Seal" };

function Tile({ s, busy, onDefault, onRename, onDelete }: {
  s: api.SignatureAsset; busy: boolean;
  onDefault: () => void; onRename: (name: string) => void; onDelete: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(s.name);
  return (
    <div style={{ border: `1px solid ${s.is_default ? C.amberBd : C.border}`, borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 8, background: C.bg }}>
      <div style={checker}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={s.data_uri} alt={s.name} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
      </div>
      {renaming ? (
        <div style={{ display: "flex", gap: 6 }}>
          <input aria-label="Name" name="name" value={name} maxLength={80} autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) { onRename(name.trim()); setRenaming(false); } if (e.key === "Escape") setRenaming(false); }}
            style={{ ...input, padding: "4px 8px", fontSize: 13 }} />
          <Btn kind="primary" disabled={busy || !name.trim()} onClick={() => { onRename(name.trim()); setRenaming(false); }}>Save</Btn>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ fontSize: 13, color: C.t1 }}>{s.name}</strong>
          <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 5, padding: "1px 7px",
            color: s.role === "seal" ? C.red : C.indigo, background: s.role === "seal" ? C.redBg : C.indigoBg }}>
            {ROLE_LABEL[s.role]}
          </span>
          {s.is_default && <span style={{ fontSize: 11, fontWeight: 700, color: C.amber, background: C.amberBg, borderRadius: 5, padding: "1px 7px" }}>default</span>}
          {s.kind === "png" && !s.has_transparency && <span title="Not transparent — it will cover what's under it" style={{ fontSize: 11, color: C.amber }}>no transparency</span>}
        </div>
      )}
      {!renaming && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {!s.is_default && <button type="button" style={link} disabled={busy} onClick={onDefault}>Make default</button>}
          <button type="button" style={link} disabled={busy} onClick={() => { setName(s.name); setRenaming(true); }}>Rename</button>
          <button type="button" style={{ ...link, color: C.red }} disabled={busy}
            onClick={() => { if (window.confirm(`Delete "${s.name}"? Bills already signed keep their copy.`)) onDelete(); }}>
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

export default function SignatureCard({ onChange }: { onChange?: (list: api.SignatureAsset[]) => void }) {
  const [list, setList] = useState<api.SignatureAsset[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState<"draw" | "upload">("draw");
  const [role, setRole] = useState<Role>("signature");
  const [name, setName] = useState("");
  const [drawn, setDrawn] = useState<string | null>(null);
  const [padKey, setPadKey] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [localUrl, setLocalUrl] = useState<string | null>(null);

  const update = useCallback((l: api.SignatureAsset[]) => { setList(l); onChange?.(l); }, [onChange]);

  useEffect(() => {
    api.fetchMySignatures().then(update).catch((e) => setErr(errText(e)));
  }, [update]);

  useEffect(() => {
    if (!file) { setLocalUrl(null); return; }
    const u = URL.createObjectURL(file);
    setLocalUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const onDrawn = useCallback((svg: string | null) => setDrawn(svg), []);
  const pending: File | null =
    mode === "upload" ? file : drawn ? new File([drawn], "signature.svg", { type: "image/svg+xml" }) : null;

  async function run(fn: () => Promise<api.SignatureAsset[]>, msg?: string) {
    setBusy(true); setErr(null); setOk(null);
    try { update(await fn()); if (msg) setOk(msg); return true; }
    catch (e) { setErr(errText(e)); return false; }
    finally { setBusy(false); }
  }

  async function save() {
    if (!pending) return;
    const done = await run(
      () => api.addMySignature(pending, name.trim() || ROLE_LABEL[role], role),
      `${ROLE_LABEL[role]} saved.`,
    );
    if (done) {
      setAdding(false); setName(""); setDrawn(null); setPadKey((k) => k + 1); setFile(null); setFileKey((k) => k + 1);
    }
  }

  const sigs = (list ?? []).filter((s) => s.role === "signature");
  const seals = (list ?? []).filter((s) => s.role === "seal");
  const grid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 10 };
  const tab = (id: "draw" | "upload", label: string) => (
    <button type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}
      style={{ background: "none", border: "none", padding: "6px 12px", fontSize: 13, cursor: "pointer",
        fontWeight: mode === id ? 700 : 500, color: mode === id ? C.amber : C.t3,
        borderBottom: `2px solid ${mode === id ? C.amber : "transparent"}`, marginBottom: -1 }}>{label}</button>
  );
  const tiles = (arr: api.SignatureAsset[]) => (
    <div style={grid}>
      {arr.map((s) => (
        <Tile key={s.id} s={s} busy={busy}
          onDefault={() => run(() => api.updateMySignature(s.id, { is_default: true }))}
          onRename={(n) => run(() => api.updateMySignature(s.id, { name: n }))}
          onDelete={() => run(() => api.deleteMySignature(s.id), "Deleted.")} />
      ))}
    </div>
  );

  return (
    <Card title="My signatures & seals" right={!adding ? <Btn kind="primary" onClick={() => { setAdding(true); setOk(null); }}>+ Add</Btn> : undefined}>
      {!list && !err && <ListSkeleton rows={2} />}
      {list && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.t3, marginBottom: 6 }}>
              Signatures <span style={{ fontWeight: 400, color: C.t4 }}>— go in the template&apos;s signature box. A sign with your seal drawn in it counts as a signature.</span>
            </div>
            {sigs.length ? tiles(sigs) : <div style={{ fontSize: 13, color: C.t4 }}>No signatures yet.</div>}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.t3, marginBottom: 6 }}>
              Seals <span style={{ fontWeight: 400, color: C.t4 }}>— optional, go in the template&apos;s seal box when you pick one while signing.</span>
            </div>
            {seals.length ? tiles(seals) : <div style={{ fontSize: 13, color: C.t4 }}>No seals yet.</div>}
          </div>
        </div>
      )}

      {adding && (
        <div style={{ marginTop: 14, borderTop: `1px solid ${C.border}`, paddingTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
            <Field label="Name" htmlFor="sig-name">
              <input id="sig-name" name="name" autoComplete="off" maxLength={80} value={name}
                placeholder={role === "seal" ? "Office seal" : "Full signature"} onChange={(e) => setName(e.target.value)} style={input} />
            </Field>
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: C.t3, marginBottom: 4 }}>Type</div>
              <div style={{ display: "flex", gap: 14, fontSize: 13, paddingTop: 8 }}>
                <label><input type="radio" name="sig-role" checked={role === "signature"} onChange={() => setRole("signature")} /> Signature</label>
                <label><input type="radio" name="sig-role" checked={role === "seal"} onChange={() => setRole("seal")} /> Seal</label>
              </div>
            </div>
          </div>
          <div role="tablist" style={{ display: "flex", gap: 4, borderBottom: `1px solid ${C.border}` }}>
            {tab("draw", "Draw")}
            {tab("upload", "Upload SVG / PNG")}
          </div>
          {mode === "draw" ? (
            <SignaturePad key={padKey} onChange={onDrawn} />
          ) : (
            <div style={{ display: "flex", gap: 10, alignItems: "stretch", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <Field label="SVG or transparent PNG" htmlFor="sig-file">
                  <input key={fileKey} id="sig-file" name="file" type="file" accept=".svg,.png,image/svg+xml,image/png"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={input} />
                </Field>
              </div>
              {localUrl && (
                <div style={{ ...checker, width: 200 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={localUrl} alt="Preview" style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                </div>
              )}
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <Btn kind="primary" disabled={busy || !pending} onClick={save}>{busy ? "Saving…" : `Save ${ROLE_LABEL[role].toLowerCase()}`}</Btn>
            <Btn disabled={busy} onClick={() => setAdding(false)}>Cancel</Btn>
          </div>
          <div style={{ fontSize: 12, color: C.t4 }}>
            Crop it tight. It&apos;s scaled to fit the template&apos;s box. Only you can see or use these; each signed bill keeps its own copy.
          </div>
        </div>
      )}
      {err && <div style={{ marginTop: 10 }}><Msg>{err}</Msg></div>}
      {ok && <div style={{ marginTop: 10 }}><Msg kind="ok">{ok}</Msg></div>}
    </Card>
  );
}
