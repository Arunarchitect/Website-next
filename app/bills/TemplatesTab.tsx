"use client";
// app/bills/TemplatesTab.tsx — upload / preview / activate / delete SVG bill templates
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { Btn, Busy, Card, Field, ListSkeleton, Msg, Skeleton, errText, input } from "./ui";

const setActive = (id: number, is_active: boolean) =>
  api.call<api.BillTemplate>(`/api/feecalc/bill-templates/${id}/`, {
    method: "PATCH",
    body: JSON.stringify({ is_active }),
  });

export default function TemplatesTab({ orgId }: { orgId: number }) {
  const [items, setItems] = useState<api.BillTemplate[]>([]);
  const [tokens, setTokens] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0); // remounts the file input to clear it
  const [loading, setLoading] = useState(true);
  const [tokensLoading, setTokensLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null); // label of the running action
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [replaceFor, setReplaceFor] = useState<api.BillTemplate | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [newName, setNewName] = useState("");

  async function rename(t: api.BillTemplate) {
    const name = newName.trim();
    if (!name || name === t.name) { setRenaming(null); return; }
    await act(async () => {
      await api.call<api.BillTemplate>(`/api/feecalc/bill-templates/${t.id}/`, {
        method: "PATCH", body: JSON.stringify({ name }),
      });
      setRenaming(null);
      setOk(`Renamed to "${name}". Bills already made keep their PDFs.`);
    }, "Renaming…");
  }
  const replaceInput = useRef<HTMLInputElement>(null);

  function pickReplacement(t: api.BillTemplate) {
    setReplaceFor(t);
    if (replaceInput.current) { replaceInput.current.value = ""; replaceInput.current.click(); }
  }
  async function onReplacement(f: File | undefined) {
    const t = replaceFor;
    if (!f || !t) return;
    await act(async () => {
      const res = await api.replaceTemplateSvg(t.id, f);
      setOk(res.has_signature_box === false
        ? `"${t.name}" updated — but it still has no element with id="signature".`
        : `"${t.name}" updated. Bills using it pick up the change when they are signed or regenerated.`);
    }, "Replacing SVG…");
  }

  const load = useCallback(() => {
    return api.fetchTemplates(orgId).then(setItems).catch((e) => setErr(errText(e))).finally(() => setLoading(false));
  }, [orgId]);
  useEffect(() => { setLoading(true); load(); }, [load]);
  useEffect(() => {
    api.fetchTokens().then((d) => {
      const raw = Array.isArray(d) ? d : ((d as { tokens?: unknown[] })?.tokens ?? []);
      setTokens(raw.map((t) => (typeof t === "string" ? t : String((t as { token?: string }).token ?? JSON.stringify(t)))));
    }).catch(() => setTokens([])).finally(() => setTokensLoading(false));
  }, []);

  async function upload() {
    if (busy) return;
    if (!name.trim() || !file) return setErr("Enter a name and choose an SVG file.");
    const fd = new FormData();
    fd.append("organisation", String(orgId));
    fd.append("name", name.trim());
    fd.append("svg_file", file);
    fd.append("is_active", "true"); // multipart treats a missing boolean as false
    setBusy("Uploading template…"); setErr(null); setOk(null);
    try {
      await api.uploadTemplate(fd);
      setName(""); setFile(null); setFileKey((k) => k + 1);
      setOk("Template uploaded.");
      await load();
    } catch (e) { setErr(errText(e)); } finally { setBusy(null); }
  }

  async function act(fn: () => Promise<unknown>, label: string, confirmMsg?: string, reload = true) {
    if (busy) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(label); setErr(null); setOk(null);
    try { await fn(); if (reload) await load(); } catch (e) { setErr(errText(e)); } finally { setBusy(null); }
  }

  return (
    <Busy on={!!busy} label={busy ?? ""}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <Card title="Upload a template">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <Field label="Name" htmlFor="tpl-name">
              <input id="tpl-name" name="name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} style={input} />
            </Field>
            <Field label="SVG file (A4, 210×297 mm)" htmlFor="tpl-svg">
              <input key={fileKey} id="tpl-svg" name="svg_file" type="file" accept=".svg,image/svg+xml" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={input} />
            </Field>
          </div>
          <div style={{ marginTop: 10 }}><Btn kind="primary" disabled={!!busy} onClick={upload}>{busy === "Uploading template…" ? "Uploading…" : "Upload template"}</Btn></div>
          {err && <div style={{ marginTop: 10 }}><Msg>{err}</Msg></div>}
          {ok && <div style={{ marginTop: 10 }}><Msg kind="ok">{ok}</Msg></div>}
        </Card>

        <input ref={replaceInput} type="file" accept=".svg,image/svg+xml" aria-label="Replacement SVG"
          style={{ display: "none" }} onChange={(e) => onReplacement(e.target.files?.[0])} />

        <Card title="Your templates">
          {loading && <ListSkeleton rows={2} />}
          {!loading && items.length === 0 && <div style={{ fontSize: 13, color: C.t4 }}>No templates yet. Upload an SVG based on sample_bill_template.svg.</div>}
          {!loading && items.map((t) => (
            <div key={t.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", borderTop: `1px solid ${C.border}`, padding: "9px 0" }}>
              <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600, color: C.t1 }}>
                {renaming === t.id ? (
                  <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                    <input aria-label="Template name" name="name" autoFocus maxLength={120} value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") rename(t); if (e.key === "Escape") setRenaming(null); }}
                      style={{ ...input, width: 220, padding: "4px 8px", fontSize: 13 }} />
                    <Btn kind="primary" disabled={!!busy || !newName.trim()} onClick={() => rename(t)}>Save</Btn>
                    <Btn disabled={!!busy} onClick={() => setRenaming(null)}>Cancel</Btn>
                  </span>
                ) : (
                  <>
                    {t.name}
                    <button type="button" title="Rename template" disabled={!!busy}
                      onClick={() => { setNewName(t.name); setRenaming(t.id); }}
                      style={{ marginLeft: 6, fontSize: 11.5, fontWeight: 400, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0 }}>
                      rename
                    </button>
                  </>
                )}
                <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: C.t4 }}>
                  {t.is_active ? "Active" : "Inactive"}
                </span>
                {t.has_signature_box === false && (
                  <span title='Add a rectangle with id="signature" to enable signing'
                    style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: C.amber, background: C.amberBg, borderRadius: 5, padding: "2px 7px" }}>
                    no signature box
                  </span>
                )}
                {t.has_signature_box && (
                  <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: C.green, background: C.greenBg, borderRadius: 5, padding: "2px 7px" }}>
                    signature box ✓
                  </span>
                )}
                {t.has_seal_box && (
                  <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: C.green, background: C.greenBg, borderRadius: 5, padding: "2px 7px" }}>
                    seal box ✓
                  </span>
                )}
                {t.has_items_box && (
                  <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: C.green, background: C.greenBg, borderRadius: 5, padding: "2px 7px" }}>
                    items box ✓
                  </span>
                )}
                {t.has_note_box && (
                  <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: C.green, background: C.greenBg, borderRadius: 5, padding: "2px 7px" }}>
                    note box ✓
                  </span>
                )}
                {t.has_heading_box && (
                  <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: C.green, background: C.greenBg, borderRadius: 5, padding: "2px 7px" }}>
                    heading box ✓
                  </span>
                )}
                {t.has_client_box && (
                  <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: C.green, background: C.greenBg, borderRadius: 5, padding: "2px 7px" }}>
                    client box ✓
                  </span>
                )}
              </span>
              <Btn disabled={!!busy} onClick={() => act(() => api.downloadTemplateSvg(t.id, t.name), "Downloading…", undefined, false)}>Download SVG</Btn>
              <Btn disabled={!!busy} onClick={() => pickReplacement(t)}>Replace SVG</Btn>
              <Btn disabled={!!busy} onClick={() => act(() => setActive(t.id, !t.is_active), t.is_active ? "Deactivating…" : "Activating…")}>
                {t.is_active ? "Deactivate" : "Activate"}
              </Btn>
              <Btn disabled={!!busy} onClick={() => act(() => api.previewTemplate(t.id), "Rendering preview…", undefined, false)}>Preview PDF</Btn>
              <Btn kind="danger" disabled={!!busy} onClick={() => act(() => api.deleteTemplate(t.id), "Deleting template…", `Delete template "${t.name}"?`)}>Delete</Btn>
            </div>
          ))}
        </Card>

        <Card title="Tokens you can use in the SVG">
          {tokensLoading ? (
            <div role="status" aria-label="Loading" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {[90, 110, 80, 120, 100, 85, 130, 95].map((w, i) => <Skeleton key={i} w={w} h={22} r={5} />)}
            </div>
          ) : tokens.length === 0 ? <div style={{ fontSize: 13, color: C.t4 }}>Token list unavailable.</div> : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {tokens.map((t) => (
                <code key={t} style={{ fontSize: 12, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 5, padding: "2px 7px" }}>{t}</code>
              ))}
            </div>
          )}
          <div style={{ fontSize: 12, color: C.t4, marginTop: 10 }}>
            SVG text doesn&apos;t wrap, so keep values short. Convert Malayalam or other complex-script text to paths.
          </div>
          <div style={{ fontSize: 12.5, color: C.t3, marginTop: 10, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "9px 12px" }}>
            <strong style={{ color: C.t1 }}>Signature box:</strong> draw a rectangle where the sign goes (just above the
            signature line) and set its id to <code>signature</code> — in Inkscape: Object → Object Properties → ID.
            When a bill is signed, the signer&apos;s SVG/PNG is fitted into that box; unsigned bills don&apos;t show it.
            Preview PDF shows the box so you can check its position.
          </div>
          <div style={{ fontSize: 12.5, color: C.t3, marginTop: 8, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "9px 12px" }}>
            <strong style={{ color: C.t1 }}>Seal box (optional):</strong> another rectangle with id <code>seal</code> — the signer can
            pick one of their seals for it when signing. Unsigned bills, or bills signed without a seal, don&apos;t show it.
          </div>
          <div style={{ fontSize: 12.5, color: C.t3, marginTop: 8, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "9px 12px" }}>
            <strong style={{ color: C.t1 }}>Items box (optional):</strong> a rectangle with id <code>items</code> over the particulars
            area. Lump-sum bills list their items in it, one row each (&quot;1. Description&quot; on the left, amount on the right);
            stage bills show one row with the stage and amount. Set the box&apos;s <code>font-size</code> attribute to change the
            text size (default 3.3). Use it instead of the {"{{stage_name}}"} / {"{{amount}}"} line in the particulars.
          </div>
          <div style={{ fontSize: 12.5, color: C.t3, marginTop: 8, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "9px 12px" }}>
            <strong style={{ color: C.t1 }}>Heading and client boxes (optional):</strong> a rectangle with id <code>heading</code> prints
            the heading typed on the bill; its <code>data-default</code> attribute is the heading used when a bill has none. A rectangle
            with id <code>client</code> prints the salutation and client name, then the address typed on the bill. Both wrap to the box.
          </div>
        </Card>
      </div>
    </Busy>
  );
}