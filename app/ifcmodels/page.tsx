"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { authHeader } from "../ifc/loadModel";
import ShareLinksPanel from "./ShareLinksPanel";
import type { ShareItem } from "./guestLinksPdf";

// Same origin as the Django API. Adjust the env name if yours differs.
const API = (process.env.NEXT_PUBLIC_HOST ?? "").replace(/\/$/, "");
const MAX_BYTES = 200 * 1024 * 1024;
// Where the existing viewer lives. It reads ?model=<id> or ?guest=<code>.
const VIEWER = "/ifc";

type IfcFile = {
  id: number;
  name: string;
  description: string;
  project: number;
  project_name: string;
  organisation: number;
  organisation_name: string;
  original_filename: string;
  size: number;
  uploaded_by_name: string;
  uploaded_at: string;
  can_edit: boolean;
  has_guest_link: boolean;
  guest_access_code: string | null;
};

type ProjectOpt = {
  id: number;
  name: string;
  organisation: number;
  organisation_name: string;
  can_upload: boolean;
};

function messageFrom(body: unknown, status: number) {
  if (body && typeof body === "object") {
    const d = body as Record<string, unknown>;
    if (typeof d.detail === "string") return d.detail;
    const parts = Object.values(d).flat().filter((v): v is string => typeof v === "string");
    if (parts.length) return parts.join(" ");
  }
  if (status === 401) return "Your session has expired. Sign in again.";
  return `Request failed (${status}).`;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...authHeader(), ...(init.headers as Record<string, string> | undefined) },
  });
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {}
    throw new Error(messageFrom(body, res.status));
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

function sendFile(form: FormData, onProgress: (loaded: number, total: number) => void): Promise<IfcFile> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API}/api/ifc/`);
    Object.entries(authHeader()).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded, e.total);
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as IfcFile);
      else reject(new Error(messageFrom(body, xhr.status)));
    };
    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.send(form);
  });
}

const fmtSize = (b: number) =>
  b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1024 ** 2).toFixed(1)} MB`;
const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

export default function IfcModelsPage() {
  const [files, setFiles] = useState<IfcFile[]>([]);
  const [projects, setProjects] = useState<ProjectOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [org, setOrg] = useState<number | null>(null);
  const [project, setProject] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);

  // Group sharing
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [shareItems, setShareItems] = useState<ShareItem[] | null>(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      api<IfcFile[]>("/api/ifc/", { signal: ctrl.signal }),
      api<ProjectOpt[]>("/api/ifc/projects/", { signal: ctrl.signal }),
    ])
      .then(([f, p]) => {
        setFiles(f);
        setProjects(p);
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, []);

  const orgs = useMemo(() => {
    const m = new Map<number, string>();
    projects.forEach((p) => m.set(p.organisation, p.organisation_name));
    return [...m].map(([id, name]) => ({ id, name }));
  }, [projects]);

  const projectsInOrg = useMemo(
    () => projects.filter((p) => org === null || p.organisation === org),
    [projects, org],
  );

  const inOrg = useMemo(() => files.filter((f) => org === null || f.organisation === org), [files, org]);

  const countByProject = useMemo(() => {
    const m = new Map<number, number>();
    inOrg.forEach((f) => m.set(f.project, (m.get(f.project) ?? 0) + 1));
    return m;
  }, [inOrg]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inOrg.filter(
      (f) =>
        (project === null || f.project === project) &&
        (!q || `${f.name} ${f.project_name} ${f.original_filename}`.toLowerCase().includes(q)),
    );
  }, [inOrg, project, query]);

  // Anyone who can see a model can share it. Only editors can revoke or delete.
  const selectable = shown;
  const allSelected = selectable.length > 0 && selectable.every((f) => selected.has(f.id));
  const selectedCount = files.filter((f) => selected.has(f.id)).length;

  const uploadTargets = projects.filter((p) => p.can_upload);

  // Option text for the phone project select
  const projectOption = (p: ProjectOpt) => (
    <option key={p.id} value={p.id}>
      {p.name} ({countByProject.get(p.id) ?? 0})
    </option>
  );

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 6000);
  }, []);

  const replaceFile = (updated: IfcFile) => setFiles((fs) => fs.map((f) => (f.id === updated.id ? updated : f)));

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const toggleAll = () =>
    setSelected((s) => {
      const n = new Set(s);
      selectable.forEach((f) => (allSelected ? n.delete(f.id) : n.add(f.id)));
      return n;
    });

  async function remove(f: IfcFile) {
    if (!window.confirm(`Delete "${f.name}"? The file is removed from the server and cannot be restored.`)) return;
    try {
      await api(`/api/ifc/${f.id}/`, { method: "DELETE" });
      setFiles((fs) => fs.filter((x) => x.id !== f.id));
      setSelected((s) => {
        const n = new Set(s);
        n.delete(f.id);
        return n;
      });
      flash(`Deleted ${f.name}`);
    } catch (e) {
      flash((e as Error).message);
    }
  }

  async function download(f: IfcFile) {
    try {
      const res = await fetch(`${API}/api/ifc/${f.id}/file/?download=1`, { headers: authHeader() });
      if (!res.ok) throw new Error(messageFrom(null, res.status));
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = f.original_filename || `${f.name}.ifc`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      flash((e as Error).message);
    }
  }

  async function revokeGuestLink(f: IfcFile) {
    try {
      replaceFile(await api<IfcFile>(`/api/ifc/${f.id}/share/`, { method: "DELETE" }));
      flash("Guest link revoked");
    } catch (e) {
      flash((e as Error).message);
    }
  }

  // Guest links for the given models, one after another. Existing links are reused.
  async function shareFiles(chosen: IfcFile[]) {
    if (!chosen.length || sharing) return;
    setSharing(true);
    const items: ShareItem[] = [];
    const missing: string[] = []; // no guest link yet, and this user may not create one
    const failed: string[] = [];
    for (const f of chosen) {
      try {
        let code = f.has_guest_link ? f.guest_access_code : null; // reuse an existing link
        if (!code && f.can_edit) {
          const updated = await api<IfcFile>(`/api/ifc/${f.id}/share/`, { method: "POST" });
          replaceFile(updated);
          code = updated.guest_access_code;
        }
        if (!code) {
          if (f.can_edit) failed.push(f.name);
          else missing.push(f.name);
          continue;
        }
        items.push({
          name: f.name,
          project: `${f.organisation_name} / ${f.project_name}`,
          url: `${window.location.origin}${VIEWER}?guest=${code}`,
        });
      } catch {
        failed.push(f.name);
      }
    }
    setSharing(false);
    const notes: string[] = [];
    if (missing.length) notes.push(`No guest link yet for ${missing.join(", ")}. Ask an admin to create one.`);
    if (failed.length) notes.push(`Could not create links for: ${failed.join(", ")}.`);
    if (notes.length) flash(notes.join(" "));
    if (items.length) setShareItems(items);
  }
  const shareSelected = () => shareFiles(files.filter((f) => selected.has(f.id)));

  return (
    <main className="ifm">
      <style>{css}</style>

      <header className="ifm-head">
        <div>
          <h1>IFC models</h1>
          <p className="ifm-sub">
            {loading ? "Loading…" : `${shown.length} of ${files.length} model${files.length === 1 ? "" : "s"}`}
          </p>
        </div>
        {uploadTargets.length > 0 && (
          <button type="button" className="ifm-btn primary" onClick={() => setUploading((v) => !v)}>
            {uploading ? "Close upload" : "Upload model"}
          </button>
        )}
      </header>

      {uploading && (
        <UploadPanel
          targets={uploadTargets}
          initialProject={project ?? uploadTargets[0]?.id}
          onClose={() => setUploading(false)}
          onDone={(f) => setFiles((fs) => [f, ...fs])}
        />
      )}

      {shareItems && (
        <ShareLinksPanel
          key={shareItems.map((i) => i.url).join()}
          items={shareItems}
          flash={flash}
          onClose={() => setShareItems(null)}
        />
      )}

      <p className="ifm-notice" role="status" aria-live="polite">
        {notice}
      </p>
      {error && <p className="ifm-error">{error}</p>}

      <div className="ifm-body">
        <aside className="ifm-side" aria-label="Filters">
          {orgs.length > 1 && (
            <label className="ifm-field">
              Organisation
              <select
                value={org ?? ""}
                onChange={(e) => {
                  setOrg(e.target.value ? Number(e.target.value) : null);
                  setProject(null);
                }}
              >
                <option value="">All organisations</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Phone only: replaces the project list */}
          <label className="ifm-field ifm-project-select">
            Project
            <select
              value={project ?? ""}
              onChange={(e) => setProject(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">All projects ({inOrg.length})</option>
              {org === null && orgs.length > 1
                ? orgs.map((o) => (
                    <optgroup key={o.id} label={o.name}>
                      {projectsInOrg.filter((p) => p.organisation === o.id).map(projectOption)}
                    </optgroup>
                  ))
                : projectsInOrg.map(projectOption)}
            </select>
          </label>

          <label className="ifm-field">
            Search
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name or project"
            />
          </label>

          <nav className="ifm-projects" aria-label="Projects">
            <button
              type="button"
              className={project === null ? "on" : ""}
              aria-pressed={project === null}
              onClick={() => setProject(null)}
            >
              <span>All projects</span>
              <b>{inOrg.length}</b>
            </button>
            {projectsInOrg.map((p) => (
              <button
                key={p.id}
                type="button"
                className={project === p.id ? "on" : ""}
                aria-pressed={project === p.id}
                onClick={() => setProject(p.id)}
              >
                <span>
                  {p.name}
                  {orgs.length > 1 && org === null && <small>{p.organisation_name}</small>}
                </span>
                <b>{countByProject.get(p.id) ?? 0}</b>
              </button>
            ))}
          </nav>
        </aside>

        <section className="ifm-list" aria-label="Models">
          {selectable.length > 0 && (
            <div className="ifm-select">
              <label>
                <input type="checkbox" checked={allSelected} onChange={toggleAll} /> Select to share
              </label>
              {selectedCount > 0 && (
                <>
                  <span>{selectedCount} selected</span>
                  <button type="button" className="ifm-btn primary" onClick={shareSelected} disabled={sharing}>
                    {sharing ? "Creating links…" : "Share selected"}
                  </button>
                  <button type="button" className="ifm-btn" onClick={() => setSelected(new Set())}>
                    Clear
                  </button>
                </>
              )}
            </div>
          )}

          {!loading && shown.length === 0 && (
            <p className="ifm-empty">
              {files.length === 0
                ? uploadTargets.length > 0
                  ? "No IFC models yet. Use Upload model to add the first one."
                  : "No IFC models have been shared with you yet."
                : "No models match these filters."}
            </p>
          )}

          {shown.map((f) => (
            <article key={f.id} className="ifm-row">
              <div className="ifm-first">
                <input
                  type="checkbox"
                  aria-label={`Select ${f.name}`}
                  checked={selected.has(f.id)}
                  onChange={() => toggle(f.id)}
                />
                <Link href={`${VIEWER}?model=${f.id}`} className="ifm-open">
                  <span className="ifm-name">{f.name}</span>
                  <span className="ifm-meta">
                    {f.organisation_name} / {f.project_name}
                  </span>
                </Link>
              </div>
              <span className="ifm-facts">
                {fmtSize(f.size)}
                <small>
                  {f.uploaded_by_name}, {fmtDate(f.uploaded_at)}
                </small>
              </span>
              <span className="ifm-actions">
                <button type="button" className="ifm-btn" onClick={() => download(f)}>
                  Download
                </button>
                <button type="button" className="ifm-btn" onClick={() => shareFiles([f])} disabled={sharing}>
                  Share
                </button>
                {f.can_edit && (
                  <>
                    {f.has_guest_link && (
                      <button type="button" className="ifm-btn" onClick={() => revokeGuestLink(f)}>
                        Revoke link
                      </button>
                    )}
                    <button type="button" className="ifm-btn danger" onClick={() => remove(f)}>
                      Delete
                    </button>
                  </>
                )}
              </span>
            </article>
          ))}
        </section>
      </div>
    </main>
  );
}

function UploadPanel({
  targets,
  initialProject,
  onDone,
  onClose,
}: {
  targets: ProjectOpt[];
  initialProject?: number;
  onDone: (f: IfcFile) => void;
  onClose: () => void;
}) {
  const start = targets.find((t) => t.id === initialProject);
  const orgOptions = useMemo(() => {
    const m = new Map<number, string>();
    targets.forEach((t) => m.set(t.organisation, t.organisation_name));
    return [...m].map(([id, name]) => ({ id, name }));
  }, [targets]);

  const [orgId, setOrgId] = useState<number | undefined>(
    start?.organisation ?? (orgOptions.length === 1 ? orgOptions[0].id : undefined),
  );
  const [projectId, setProjectId] = useState<number | undefined>(start?.id);
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [done, setDone] = useState<IfcFile | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const orgProjects = useMemo(() => targets.filter((t) => t.organisation === orgId), [targets, orgId]);
  const busy = progress !== null && !done;
  const pct = progress ? Math.round((progress.loaded / progress.total) * 100) : 0;

  function pick(f: File | null) {
    setErr(null);
    if (f && !f.name.toLowerCase().endsWith(".ifc")) {
      setFile(null);
      return setErr("Choose a .ifc file.");
    }
    if (f && f.size > MAX_BYTES) {
      setFile(null);
      return setErr("This file is larger than 200 MB.");
    }
    setFile(f);
  }

  async function submit() {
    if (!file || !projectId) return;
    const form = new FormData();
    form.append("project", String(projectId));
    if (name.trim()) form.append("name", name.trim());
    form.append("file", file);
    setErr(null);
    setProgress({ loaded: 0, total: file.size });
    try {
      const created = await sendFile(form, (loaded, total) => setProgress({ loaded, total }));
      setDone(created);
      onDone(created);
    } catch (e) {
      setErr((e as Error).message);
      setProgress(null);
    }
  }

  function reset() {
    setDone(null);
    setProgress(null);
    setFile(null);
    setName("");
    setErr(null);
  }

  if (done) {
    return (
      <section className="ifm-upload ifm-done" aria-label="Upload complete" role="status">
        <p>
          <strong>Upload complete.</strong> {done.name} is now in {done.organisation_name} / {done.project_name}.
        </p>
        <div className="ifm-upload-go">
          <Link className="ifm-btn primary" href={`${VIEWER}?model=${done.id}`}>
            Open model
          </Link>
          <button type="button" className="ifm-btn" onClick={reset}>
            Upload another
          </button>
          <button type="button" className="ifm-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="ifm-upload" aria-label="Upload a model">
      <label className="ifm-field">
        Organisation
        <select
          value={orgId ?? ""}
          disabled={busy}
          onChange={(e) => {
            setOrgId(e.target.value ? Number(e.target.value) : undefined);
            setProjectId(undefined);
          }}
        >
          <option value="">Choose an organisation</option>
          {orgOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="ifm-field">
        Project
        <select
          value={projectId ?? ""}
          disabled={busy || orgId === undefined}
          onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : undefined)}
        >
          <option value="">{orgId === undefined ? "Choose an organisation first" : "Choose a project"}</option>
          {orgProjects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="ifm-field">
        Display name (optional)
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
          placeholder="Defaults to the file name"
        />
      </label>
      <label className="ifm-field">
        IFC file (up to 200 MB)
        <input type="file" accept=".ifc" onChange={(e) => pick(e.target.files?.[0] ?? null)} disabled={busy} />
      </label>

      <div className="ifm-upload-go">
        <button type="button" className="ifm-btn primary" onClick={submit} disabled={!file || !projectId || busy}>
          {busy ? "Uploading…" : "Upload"}
        </button>
      </div>

      {progress && (
        <div className="ifm-progress" role="status" aria-live="polite">
          <progress value={pct} max={100} />
          <span>
            {pct >= 100
              ? "Saving on the server…"
              : `${pct}%, ${fmtSize(progress.loaded)} of ${fmtSize(progress.total)}`}
          </span>
        </div>
      )}
      {err && <p className="ifm-error">{err}</p>}
    </section>
  );
}

const css = `
.ifm{--ink:#14212b;--slate:#5a6b78;--line:#d3dbe1;--ground:#fbfcfc;--panel:#f0f4f7;--accent:#1b5fa7;--accent-ink:#fff;--bad:#b3261e;
  max-width:1120px;margin:0 auto;padding:28px 20px 64px;color:var(--ink);background:var(--ground);font-size:14px;line-height:1.45}
@media (prefers-color-scheme:dark){.ifm{--ink:#e6edf2;--slate:#93a4b1;--line:#27343e;--ground:#0f161c;--panel:#16202a;--accent:#6aa9ee;--accent-ink:#0b1722;--bad:#f08a82}}
.ifm *{box-sizing:border-box}
.ifm-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:8px}
.ifm h1{font-size:26px;line-height:1.15;margin:0;font-weight:650;letter-spacing:-.01em}
.ifm-sub{margin:4px 0 0;color:var(--slate)}
.ifm-notice{min-height:20px;margin:8px 0;color:var(--accent);word-break:break-all}
.ifm-error{color:var(--bad);margin:8px 0}
.ifm-body{display:grid;grid-template-columns:240px 1fr;gap:32px;align-items:start}
.ifm-side{display:grid;gap:14px}
.ifm-field{display:grid;gap:4px;color:var(--slate);font-size:13px}
.ifm select,.ifm input[type=search],.ifm input:not([type]),.ifm input[type=file]{width:100%;padding:8px 10px;font:inherit;color:var(--ink);background:var(--ground);border:1px solid var(--line);border-radius:4px}
.ifm :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ifm-projects{display:grid;border-top:1px solid var(--line)}
.ifm-projects button{display:flex;justify-content:space-between;align-items:baseline;gap:8px;text-align:left;padding:9px 10px;font:inherit;color:var(--ink);background:none;border:0;border-bottom:1px solid var(--line);border-left:3px solid transparent;cursor:pointer}
.ifm-projects button:hover{background:var(--panel)}
.ifm-projects button.on{background:var(--panel);border-left-color:var(--accent);font-weight:600}
.ifm-projects small{display:block;color:var(--slate);font-weight:400;font-size:12px}
.ifm-projects b{font-weight:500;color:var(--slate);font-variant-numeric:tabular-nums}
.ifm .ifm-project-select{display:none}
@media (max-width:760px){
  .ifm-body{grid-template-columns:1fr;gap:16px}
  .ifm .ifm-project-select{display:grid}
  .ifm-projects{display:none}
}
.ifm-list{border-top:1px solid var(--line)}
.ifm-select{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:10px 4px;border-bottom:1px solid var(--line)}
.ifm-select label{display:flex;align-items:center;gap:6px}
.ifm-row{display:grid;grid-template-columns:1fr auto;gap:6px 16px;padding:14px 4px;border-bottom:1px solid var(--line)}
.ifm-first{display:flex;align-items:flex-start;gap:10px;min-width:0}
.ifm-first input{margin-top:5px}
.ifm-open{display:grid;gap:2px;color:inherit;text-decoration:none;min-width:0}
.ifm-name{font-size:16px;font-weight:600;color:var(--accent);overflow-wrap:anywhere}
.ifm-open:hover .ifm-name{text-decoration:underline}
.ifm-meta,.ifm-facts small{color:var(--slate);font-size:13px}
.ifm-facts{display:grid;justify-items:end;font-variant-numeric:tabular-nums}
.ifm-actions{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px}
.ifm-btn{display:inline-block;padding:6px 12px;font:inherit;color:var(--ink);background:var(--ground);border:1px solid var(--line);border-radius:4px;cursor:pointer;text-decoration:none}
.ifm-btn:hover:not(:disabled){background:var(--panel)}
.ifm-btn:disabled{opacity:.5;cursor:not-allowed}
.ifm-btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:600}
.ifm-btn.danger{color:var(--bad)}
.ifm-empty{padding:28px 4px;color:var(--slate)}
.ifm-upload{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;align-items:end;padding:16px;margin:12px 0;background:var(--panel);border:1px solid var(--line);border-radius:4px}
.ifm-upload-go{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
.ifm-upload .ifm-error{grid-column:1/-1;margin:0}
.ifm-progress{grid-column:1/-1;display:grid;gap:4px;color:var(--slate)}
.ifm progress{width:100%;height:10px}
.ifm-done{grid-template-columns:1fr}
.ifm-done p{margin:0}
.ifm-share > *{grid-column:1/-1}
.ifm-share p{margin:0}
.ifm textarea{width:100%;min-height:180px;padding:8px 10px;font:12px/1.5 ui-monospace,monospace;color:var(--ink);background:var(--ground);border:1px solid var(--line);border-radius:4px;resize:vertical}
`;