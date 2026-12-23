// FILE: app/reports/page.tsx   (LIST page: search, filters, New report)
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch as api, type Report } from "./api";
import { Icon, Modal, Spinner, ToastProvider, useToast } from "./ui";
import "./reports.css";

type Org = { id: number; name: string };
type Proj = { id: number; name: string; organisation: number };
type ReportRow = Omit<Report, "sections" | "images">;

function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  const m = s / 60;
  if (m < 60) return `${Math.floor(m)} min ago`;
  const h = m / 60;
  if (h < 24) return `${Math.floor(h)} h ago`;
  const d = h / 24;
  if (d < 7) return `${Math.floor(d)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function ReportsPage() {
  return (
    <div className="rp">
      <ToastProvider>
        <ReportsList />
      </ToastProvider>
    </div>
  );
}

function ReportsList() {
  const router = useRouter();
  const toast = useToast();

  // organisations the user can write reports for; empty for clients
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [projects, setProjects] = useState<Proj[]>([]);
  const [reports, setReports] = useState<ReportRow[] | null>(null);

  // filters
  const [fOrg, setFOrg] = useState("");
  const [fProject, setFProject] = useState("");
  const [q, setQ] = useState("");

  // create dialog
  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState("");
  const [orgId, setOrgId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [creating, setCreating] = useState(false);

  // delete dialog
  const [toDelete, setToDelete] = useState<ReportRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadOptions = useCallback(async () => {
    try {
      const res = await api("/docs/options/");
      if (!res.ok) return toast(`Couldn't load organisations (${res.status}). Are you signed in?`, "error");
      const data = await res.json();
      setOrgs(data.organisations);
      setProjects(data.projects);
      if (data.organisations.length === 1) setOrgId(String(data.organisations[0].id));
    } catch {
      toast("Couldn't reach the server.", "error");
    }
  }, [toast]);

  const loadReports = useCallback(async () => {
    const qs = new URLSearchParams();
    if (fOrg) qs.set("organisation", fOrg);
    if (fProject) qs.set("project", fProject);
    try {
      const res = await api(`/docs/?${qs.toString()}`);
      if (!res.ok) {
        setReports([]);
        return toast(`Couldn't load reports (${res.status}).`, "error");
      }
      const data = await res.json();
      setReports(Array.isArray(data) ? data : data.results ?? []);
    } catch {
      setReports([]);
      toast("Couldn't reach the server.", "error");
    }
  }, [fOrg, fProject, toast]);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);
  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const createProjects = useMemo(() => projects.filter((p) => String(p.organisation) === orgId), [projects, orgId]);
  const filterProjects = useMemo(
    () => (fOrg ? projects.filter((p) => String(p.organisation) === fOrg) : projects),
    [projects, fOrg]
  );

  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!reports) return null;
    if (!t) return reports;
    return reports.filter((r) =>
      `${r.title} ${r.organisation_name} ${r.project_name ?? ""}`.toLowerCase().includes(t)
    );
  }, [reports, q]);

  const openNew = () => {
    setTitle("");
    if (fOrg) setOrgId(fOrg);
    setProjectId(fProject);
    setShowNew(true);
  };

  const create = async () => {
    if (!title.trim() || !orgId) return;
    setCreating(true);
    try {
      const res = await api("/docs/", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          organisation: Number(orgId),
          project: projectId ? Number(projectId) : null,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast(`Couldn't create the report: ${JSON.stringify(err)}`, "error");
        return setCreating(false);
      }
      const created = await res.json();
      // start with one section so the editor isn't blank
      await api("/sections/", {
        method: "POST",
        body: JSON.stringify({ report: created.id, title: "Summary", content: "## Summary\n\n", order: 0 }),
      });
      router.push(`/reports/${created.id}/edit`);
    } catch {
      toast("Couldn't reach the server.", "error");
      setCreating(false);
    }
  };

  const canCreate = !!orgs?.length;
  const isClient = orgs?.length === 0;

  const remove = async () => {
    if (!toDelete) return;
    setDeleting(true);
    const res = await api(`/docs/${toDelete.id}/`, { method: "DELETE" }).catch(() => null);
    setDeleting(false);
    if (res?.ok) {
      setReports((prev) => prev?.filter((x) => x.id !== toDelete.id) ?? prev);
      toast("Report deleted", "success");
      setToDelete(null);
    } else {
      toast("Couldn't delete the report. Only its owner, an admin or a manager can.", "error");
    }
  };

  return (
    <div className="rp-page">
      <div className="rp-head">
        <div>
          <h1 className="rp-h1">Reports</h1>
          <p className="rp-sub">
            {reports === null
              ? "Loading…"
              : isClient
                ? "Shared with you by your project team"
                : `${reports.length} report${reports.length === 1 ? "" : "s"}`}
          </p>
        </div>
        {canCreate && (
          <button className="rp-btn rp-primary" onClick={openNew}>
            <Icon name="plus" /> New report
          </button>
        )}
      </div>

      <div className="rp-toolbar">
        <div className="rp-search">
          <Icon name="search" />
          <input
            className="rp-control"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search reports"
            aria-label="Search reports"
          />
        </div>
        {canCreate && (
          <>
            <select
              className="rp-control"
              value={fOrg}
              aria-label="Filter by organisation"
              onChange={(e) => {
                setFOrg(e.target.value);
                setFProject("");
              }}
            >
              <option value="">All organisations</option>
              {orgs?.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <select
              className="rp-control"
              value={fProject}
              aria-label="Filter by project"
              onChange={(e) => setFProject(e.target.value)}
            >
              <option value="">All projects</option>
              {filterProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      {visible === null ? (
        <div className="rp-list" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rp-skel" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="rp-empty">
          {reports && reports.length > 0 ? (
            <>
              <h3>No matches</h3>
              <p>Try a different search or clear the filters.</p>
            </>
          ) : !canCreate ? (
            <>
              <h3>No reports yet</h3>
              <p>Reports appear here when your project team shares them with you.</p>
            </>
          ) : (
            <>
              <h3>No reports yet</h3>
              <p>Create a report, then write it section by section.</p>
              <button className="rp-btn rp-primary" onClick={openNew}>
                <Icon name="plus" /> New report
              </button>
            </>
          )}
        </div>
      ) : (
        <ul className="rp-list">
          {visible.map((r) => (
            <li key={r.id} className="rp-row">
              <Link href={`/reports/${r.id}`} className="rp-row-link">
                <span className="rp-row-title">{r.title}</span>
                <span className="rp-row-meta">
                  {r.organisation_name}
                  {r.project_name ? ` › ${r.project_name}` : ""}
                </span>
              </Link>
              {r.can_edit && r.shared_with_clients && <span className="rp-pill rp-pill-ok">Shared</span>}
              {r.guest_token && <span className="rp-pill rp-pill-ok">Guest link</span>}
              <span className="rp-row-time" title={new Date(r.updated_at).toLocaleString()}>
                {ago(r.updated_at)}
              </span>
              {r.can_edit !== false && (
                <Link
                  href={`/reports/${r.id}/edit`}
                  className="rp-icon-btn"
                  aria-label={`Edit ${r.title}`}
                  title="Edit"
                >
                  <Icon name="pencil" />
                </Link>
              )}
              {r.can_manage !== false && (
                <button
                  className="rp-icon-btn rp-del"
                  aria-label={`Delete ${r.title}`}
                  title="Delete"
                  onClick={() => setToDelete(r)}
                >
                  <Icon name="trash" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {showNew && (
        <Modal
          title="New report"
          busy={creating}
          onClose={() => setShowNew(false)}
          footer={
            <>
              <button className="rp-btn" onClick={() => setShowNew(false)} disabled={creating}>
                Cancel
              </button>
              <button className="rp-btn rp-primary" onClick={create} disabled={creating || !title.trim() || !orgId}>
                {creating && <Spinner />}
                {creating ? "Creating…" : "Create report"}
              </button>
            </>
          }
        >
          <div className="rp-modal-body">
            <div className="rp-field">
              <label htmlFor="rp-new-title">Title</label>
              <input
                id="rp-new-title"
                className="rp-control"
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && create()}
                placeholder="e.g. Detailed Project Report"
                maxLength={200}
              />
            </div>
            <div className="rp-field">
              <label htmlFor="rp-new-org">Organisation</label>
              <select
                id="rp-new-org"
                className="rp-control"
                value={orgId}
                onChange={(e) => {
                  setOrgId(e.target.value);
                  setProjectId("");
                }}
              >
                <option value="">Choose an organisation</option>
                {orgs?.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="rp-field" style={{ marginBottom: 0 }}>
              <label htmlFor="rp-new-project">Project (optional)</label>
              <select
                id="rp-new-project"
                className="rp-control"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                disabled={!orgId}
              >
                <option value="">Organisation-level report</option>
                {createProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Modal>
      )}

      {toDelete && (
        <Modal
          title="Delete this report?"
          busy={deleting}
          onClose={() => setToDelete(null)}
          footer={
            <>
              <button className="rp-btn" onClick={() => setToDelete(null)} disabled={deleting}>
                Cancel
              </button>
              <button className="rp-btn rp-danger" onClick={remove} disabled={deleting}>
                {deleting ? "Deleting…" : "Delete report"}
              </button>
            </>
          }
        >
          <div className="rp-modal-body">
            <p style={{ margin: 0 }}>
              “{toDelete.title}” and all of its sections and uploaded images will be deleted. This can’t be undone.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}