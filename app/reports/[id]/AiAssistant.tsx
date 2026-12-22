"use client";

/* Replaces the old "Copy for AI" buttons and the Paste JSON dialog with one
 * two-step dialog. All logic (build / validate / apply) still comes from
 * ReportJsonTool.tsx, which stays unchanged.
 */

import { useEffect, useMemo, useState } from "react";
import { Icon, Modal, Spinner, useToast } from "../ui";
import {
  applyReportOps,
  buildReportJson,
  copyText,
  validateReportJson,
  type Api,
  type ReportImage,
  type ReportMeta,
  type ReportValidation,
  type Section,
} from "./ReportJsonTool";

export default function AiAssistant({
  report,
  sections,
  images,
  api,
  initialScope,
  ensureSaved,
  onChanged,
  onClose,
}: {
  report: ReportMeta;
  sections: Section[];
  images: ReportImage[];
  api: Api;
  initialScope: number | null;
  ensureSaved: () => Promise<boolean>;
  onChanged: () => Promise<unknown>;
  onClose: () => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<"copy" | "paste">("copy");
  const [scope, setScope] = useState(initialScope == null ? "all" : String(initialScope));
  const [request, setRequest] = useState("");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<boolean | null>(null); // null = still saving
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);

  // pending edits must be on the server before a reply can be applied
  useEffect(() => {
    let alive = true;
    ensureSaved().then((ok) => alive && setSaved(ok));
    return () => {
      alive = false;
    };
  }, [ensureSaved]);

  const scopeId = scope === "all" ? undefined : Number(scope);
  const ordered = useMemo(
    () => [...sections].sort((a, b) => a.order - b.order || a.id - b.id),
    [sections]
  );

  const payload = useMemo(
    () => buildReportJson(report, sections, images, scopeId),
    [report, sections, images, scopeId]
  );
  const sizeKb = Math.max(1, Math.round(JSON.stringify(payload).length / 1024));

  const copy = async () => {
    const out = { ...payload };
    if (request.trim()) {
      out.request = `${scopeId ? "Edit the section below" : "Edit the report"} as described here: ${request.trim()}`;
    }
    const ok = await copyText(JSON.stringify(out, null, 2));
    if (!ok) return toast("Couldn't copy to the clipboard.", "error");
    toast(
      `Copied ${out.sections.length} section${out.sections.length === 1 ? "" : "s"}. Paste it into your AI.`,
      "success"
    );
    setTab("paste");
  };

  const result = useMemo<ReportValidation | null>(() => {
    if (!text.trim() || saved === null) return null;
    return validateReportJson(text, report, sections, images, saved ? 0 : 1);
  }, [text, saved, report, sections, images]);

  const apply = async () => {
    if (!result?.ok || !result.ops || !result.hasChanges) return;
    setBusy(true);
    const r = await applyReportOps(api, report.id, sections, result.ops);
    try {
      await onChanged();
    } catch {
      /* the editor shows its own error if the refresh fails */
    }
    setBusy(false);
    if (r.failed.length === 0) {
      toast(`Applied ${r.done} change${r.done === 1 ? "" : "s"}`, "success");
      onClose();
    } else {
      setFailures(r.failed);
      setText("");
    }
  };

  const changeCount = result?.ops
    ? result.ops.patches.length + result.ops.adds.length + result.ops.deletes.length
    : 0;

  return (
    <Modal
      title="AI assistant"
      size="lg"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button className="rp-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {tab === "copy" ? (
            <button className="rp-btn rp-primary" onClick={copy}>
              <Icon name="copy" /> Copy for AI
            </button>
          ) : (
            <button
              className="rp-btn rp-primary"
              onClick={apply}
              disabled={busy || !result?.ok || !result.hasChanges}
            >
              {busy && <Spinner />}
              {busy ? "Applying…" : changeCount ? `Apply ${changeCount} change${changeCount === 1 ? "" : "s"}` : "Apply"}
            </button>
          )}
        </>
      }
    >
      <div className="rp-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "copy"} onClick={() => setTab("copy")}>
          1. Copy for AI
        </button>
        <button role="tab" aria-selected={tab === "paste"} onClick={() => setTab("paste")}>
          2. Paste the reply
        </button>
      </div>

      {tab === "copy" ? (
        <div className="rp-modal-body rp-pad">
          <div className="rp-field">
            <label htmlFor="rp-ai-scope">What should the AI see?</label>
            <select
              id="rp-ai-scope"
              className="rp-control"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="all">The whole report ({ordered.length} sections)</option>
              {ordered.map((s) => (
                <option key={s.id} value={s.id}>
                  Only: {s.title || `Section ${s.id}`}
                </option>
              ))}
            </select>
          </div>
          <div className="rp-field">
            <label htmlFor="rp-ai-request">What should change?</label>
            <textarea
              id="rp-ai-request"
              className="rp-control"
              rows={5}
              autoFocus
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              placeholder="e.g. Tighten the summary to half a page and add a Risks section after Financials."
            />
            <p className="rp-hint">
              Leave this blank to write the request in your AI chat instead. About {sizeKb} KB will be copied,
              including the rules the AI must follow so its reply can be applied here.
            </p>
          </div>
        </div>
      ) : (
        <div className="rp-modal-body rp-pad">
          <div className="rp-field" style={{ marginBottom: 0 }}>
            <label htmlFor="rp-ai-reply">The AI’s reply</label>
            <textarea
              id="rp-ai-reply"
              className="rp-control rp-mono"
              rows={9}
              spellCheck={false}
              autoFocus
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFailures([]);
              }}
              placeholder="Paste the JSON here. It is checked automatically and nothing changes until you apply."
            />
            <div>
              <label className="rp-btn">
                <Icon name="plus" /> Or choose a .json file
                <input
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    setText(await f.text());
                    setFailures([]);
                  }}
                />
              </label>
            </div>
          </div>

          {saved === null && (
            <p className="rp-hint" style={{ marginTop: 10 }}>
              <Spinner /> Saving your latest edits first…
            </p>
          )}

          {failures.length > 0 && (
            <div role="alert" className="rp-alert rp-alert-error">
              <strong>Some changes couldn’t be saved. The rest were applied and the report was refreshed.</strong>
              <ul>
                {failures.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </div>
          )}

          {result && result.notes.length > 0 && (
            <div className="rp-alert rp-alert-warn">
              <strong>Worth a look</strong>
              <ul>
                {result.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          {result && !result.ok && (
            <div role="alert" className="rp-alert rp-alert-error">
              <strong>
                {result.errors.length} problem{result.errors.length === 1 ? "" : "s"} found. Nothing was changed.
              </strong>
              <ul>
                {result.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          {result?.ok && (
            <div className="rp-alert rp-alert-ok">
              <strong>{result.hasChanges ? `Ready to apply: ${result.summary}` : result.summary}</strong>
              {result.changes.length > 0 && (
                <ul className="rp-changes">
                  {result.changes.map((c, i) => (
                    <li
                      key={i}
                      className={
                        c.startsWith("Delete") ? "rp-change-delete" : c.startsWith("Add") || c.startsWith("Upload") ? "rp-change-add" : ""
                      }
                    >
                      {c}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}