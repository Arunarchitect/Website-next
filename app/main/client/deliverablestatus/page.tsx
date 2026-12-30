// app/main/client/deliverablestatus/page.tsx
// Client portal: what is done on the project, with the drawings and reports for
// each deliverable. Read-only. The API sends only what the client may see
// (project/client_views.py). Admins, managers and members can open it to check
// their projects first. Not linked from /main/client yet.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { call } from "@/app/bills/billsApi";
import "../styles.css";
import "./deliverablestatus.css";

type State = "completed" | "in_progress" | "not_started";

interface Item {
  id: number;
  name: string;
  stage: string;
  state: State;
  files: { kind: "drawing" | "report"; id: number; title: string }[];
  /** only for the team: drawings and reports the client can't see yet */
  hidden_files?: number;
}

interface Answer {
  projects: { id: number; name: string }[];
  project: { id: number; name: string; location: string; is_team: boolean; deliverables: Item[] } | null;
}

const PATH = "/main/client/deliverablestatus";

const STATE_LABEL: Record<State, string> = {
  completed: "Completed",
  in_progress: "In progress",
  not_started: "Not started",
};
const STATES = Object.keys(STATE_LABEL) as State[];

const count = (items: Item[], state: State) => items.filter((d) => d.state === state).length;

function ItemRow({ d }: { d: Item }) {
  return (
    <li className="cd-item">
      <div className="cd-line">
        <span className="cd-name">{d.name}</span>
        <span className={`cd-state cd-${d.state}`}>{STATE_LABEL[d.state]}</span>
      </div>
      {d.files.length > 0 && (
        <ul className="cd-files">
          {d.files.map((f) => (
            <li key={`${f.kind}-${f.id}`}>
              <Link href={f.kind === "drawing" ? `/drawing?openDoc=${f.id}` : `/reports/${f.id}`}>
                <span className="cd-kind">{f.kind === "drawing" ? "Drawing" : "Report"}</span>
                {f.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!!d.hidden_files && (
        <p className="cd-team">
          {d.hidden_files === 1 ? "1 file is" : `${d.hidden_files} files are`} hidden from the client: not approved,
          private or not shared.
        </p>
      )}
    </li>
  );
}

export default function ClientDeliverableStatusPage() {
  const router = useRouter();
  const [data, setData] = useState<Answer | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null); // null until the address is read
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<State | "">("");

  const load = useCallback((id: string) => {
    let current = true;
    setFailed(false);
    call<Answer>(`/api/v2/client/deliverables/${id ? `?project=${id}` : ""}`)
      .then((answer) => current && setData(answer))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (!localStorage.getItem("access")) {
      router.replace(`/auth/login?next=${encodeURIComponent(PATH + window.location.search)}`);
      return;
    }
    setProjectId(new URLSearchParams(window.location.search).get("project") ?? "");
  }, [router]);

  useEffect(() => {
    if (projectId !== null) return load(projectId);
  }, [projectId, load]);

  const choose = (id: string) => {
    window.history.replaceState(null, "", `${PATH}?project=${id}`);
    setData((d) => d && { ...d, project: null });
    setFilter("");
    setProjectId(id);
  };

  const project = data?.project ?? null;
  const items = project?.deliverables ?? [];
  const done = count(items, "completed");
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  const shown = filter ? items.filter((d) => d.state === filter) : items;
  const stages = [...new Set(shown.map((d) => d.stage))];
  const empty = items.filter((d) => d.state === "completed" && d.files.length === 0).length;

  return (
    <main className="client-page cd-page">
      <Link href="/main/client" className="cd-back">
        ← Client Portal
      </Link>
      <h1>Project progress</h1>

      {(data?.projects.length ?? 0) > 1 && (
        <select
          className="cd-project"
          aria-label="Project"
          value={project?.id ?? projectId ?? ""}
          onChange={(e) => choose(e.target.value)}
        >
          {data?.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}

      {failed && (
        <p className="cd-error" role="alert">
          The project could not be loaded.{" "}
          <button type="button" onClick={() => load(projectId ?? "")}>
            Try again
          </button>
          {projectId && (
            <button type="button" onClick={() => choose("")}>
              Show my projects
            </button>
          )}
        </p>
      )}
      {!failed && !project && (!data || data.projects.length > 0) && (
        <p className="cd-note" role="status">
          Loading…
        </p>
      )}
      {!failed && data?.projects.length === 0 && (
        <p className="cd-note">No project has been shared with you yet.</p>
      )}

      {!failed && project && (
        <>
          {project.is_team && (
            <p className="cd-preview">
              <strong>Preview.</strong> The client sees this page without the notes in this colour.
              {empty > 0 &&
                ` ${empty} completed ${empty === 1 ? "deliverable has" : "deliverables have"} no drawing or report the client can open.`}
            </p>
          )}

          {items.length === 0 ? (
            <p className="cd-note">The deliverables of this project will appear here.</p>
          ) : (
            <>
              <section className="cd-summary" aria-label={`Progress of ${project.name}`}>
                <h2>{project.name}</h2>
                {project.location && <p>{project.location}</p>}
                <progress value={done} max={items.length} aria-label="Completed deliverables" />
                <p>
                  <strong>
                    {done} of {items.length} completed
                  </strong>{" "}
                  ({pct}%)
                </p>
              </section>

              <div className="cd-filters" role="group" aria-label="Show">
                <button type="button" aria-pressed={!filter} onClick={() => setFilter("")}>
                  All {items.length}
                </button>
                {STATES.map((s) => (
                  <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)}>
                    {STATE_LABEL[s]} {count(items, s)}
                  </button>
                ))}
              </div>

              {shown.length === 0 && <p className="cd-note">Nothing here at the moment.</p>}
              {stages.map((s) => {
                const all = items.filter((d) => d.stage === s);
                return (
                  <section key={s} className="cd-stage" aria-label={`Stage ${s}`}>
                    <div className="cd-stage-head">
                      <h2>Stage {s}</h2>
                      <span>
                        {count(all, "completed")} of {all.length} completed
                      </span>
                    </div>
                    <ul className="cd-list">
                      {shown
                        .filter((d) => d.stage === s)
                        .map((d) => (
                          <ItemRow key={d.id} d={d} />
                        ))}
                    </ul>
                  </section>
                );
              })}
            </>
          )}
        </>
      )}
    </main>
  );
}
