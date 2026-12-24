"use client";
// app/bills/BillDetails.tsx — heading, salutation and client address printed on a bill.
// DetailsFields: the inputs (used by the new-bill forms). DetailsLine: shows and edits them on a bill.
import { useState } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { Btn, Field, Msg, errText, input } from "./ui";

const SALUTATIONS = ["Mr.", "Mrs.", "Ms.", "Mr. & Mrs.", "Dr.", "Er.", "Ar.", "Prof.", "M/s."];

export function DetailsFields({ id, value, onChange, headingHint, clientHint }: {
  id: string; value: api.BillDetails; onChange: (v: api.BillDetails) => void;
  /** placeholders shown while a field is empty */
  headingHint?: string; clientHint?: string;
}) {
  const set = (patch: api.BillDetails) => onChange({ ...value, ...patch });
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
      <Field label="Heading on the bill (optional)" htmlFor={`${id}-heading`}>
        <textarea id={`${id}-heading`} name="heading" rows={3} maxLength={400} value={value.heading ?? ""}
          placeholder={headingHint || "Empty = the template's own heading"}
          onChange={(e) => set({ heading: e.target.value })} style={{ ...input, fontSize: 13, resize: "vertical" }} />
      </Field>
      <Field label="Salutation (pick or type)" htmlFor={`${id}-sal`}>
        <input id={`${id}-sal`} name="client_salutation" list={`${id}-sals`} autoComplete="off" maxLength={40}
          placeholder={clientHint || "e.g. Mr."} value={value.client_salutation ?? ""}
          onChange={(e) => set({ client_salutation: e.target.value })} style={{ ...input, fontSize: 13 }} />
        <datalist id={`${id}-sals`}>{SALUTATIONS.map((s) => <option key={s} value={s} />)}</datalist>
      </Field>
      <Field label="Client address (optional)" htmlFor={`${id}-addr`}>
        <textarea id={`${id}-addr`} name="client_address" rows={3} maxLength={500} value={value.client_address ?? ""}
          placeholder={clientHint || "One line per row, up to 3 rows fit best"}
          onChange={(e) => set({ client_address: e.target.value })} style={{ ...input, fontSize: 13, resize: "vertical" }} />
      </Field>
    </div>
  );
}

/** Only the filled fields, for a new bill: what is left empty is taken from the project's last bill. */
export const filledDetails = (v: api.BillDetails): api.BillDetails =>
  Object.fromEntries(Object.entries(v).filter(([, t]) => t?.trim()));

export function DetailsLine({ bill, onChanged }: { bill: api.Bill; onChanged: () => void }) {
  const [draft, setDraft] = useState<api.BillDetails | null>(null); // null = not editing
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // an API older than these fields doesn't send them
  if (bill.source !== "generated" || bill.client_salutation === undefined) return null;
  const editable = bill.can_manage && bill.status === "draft" && !bill.is_signed;
  const heading = bill.heading || bill.default_heading;
  const sal = bill.client_salutation;
  const name = bill.client_name ?? "";
  const client = sal && !name.toLowerCase().startsWith(sal.toLowerCase()) ? `${sal} ${name}` : name;
  const address = (bill.client_address ?? "").split("\n").filter(Boolean).join(", ");

  async function save() {
    if (!draft) return;
    setBusy(true); setErr(null);
    try { await api.setBillDetails(bill.id, draft); setDraft(null); onChanged(); }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  if (!draft)
    return (
      <div style={{ fontSize: 12.5, color: C.t3, marginTop: 4, display: "flex", gap: 8, alignItems: "baseline" }}>
        <span style={{ flex: 1 }}>
          To <strong style={{ color: C.t2 }}>{client}</strong>{address ? `, ${address}` : ""}
          {heading && <span style={{ display: "block" }}>{heading}</span>}
        </span>
        {editable && (
          <button type="button" onClick={() => setDraft({ heading: bill.heading ?? "", client_salutation: sal, client_address: bill.client_address ?? "" })}
            style={{ fontSize: 11.5, color: C.teal, background: "none", border: "none", textDecoration: "underline", cursor: "pointer", padding: 0, whiteSpace: "nowrap" }}>
            edit heading / client
          </button>
        )}
      </div>
    );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10 }}>
      <DetailsFields id={`bd-${bill.id}`} value={draft} onChange={setDraft} headingHint={bill.default_heading} />
      {(bill.template_has_heading_box === false || bill.template_has_client_box === false) && (
        <span style={{ fontSize: 12, color: C.amber }}>
          This bill&apos;s template has no {[bill.template_has_heading_box === false && "heading box", bill.template_has_client_box === false && "client box"].filter(Boolean).join(" or ")},
          so the {[bill.template_has_heading_box === false && "heading", bill.template_has_client_box === false && "address"].filter(Boolean).join(" and ")} won&apos;t show on the PDF.
          Replace its SVG in the templates tab.
        </span>
      )}
      {err && <Msg>{err}</Msg>}
      <div style={{ display: "flex", gap: 8 }}>
        <Btn kind="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</Btn>
        <Btn disabled={busy} onClick={() => { setDraft(null); setErr(null); }}>Cancel</Btn>
      </div>
    </div>
  );
}
