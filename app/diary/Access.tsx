// app/diary/Access.tsx - who can use the diary. Only the owner gets this window.
"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { addGrant, getAccess, removeGrant, setClients, type AccessState, type Grant } from "./api";
import Icon from "./Icon";

const KINDS = [
  { id: "person", label: "Person" },
  { id: "organisation", label: "Organisation" },
  { id: "project", label: "Project" },
] as const;
type Kind = Grant["kind"];

const HINT: Record<Kind, string> = {
  person: "One person with an account on this site.",
  organisation: "Everyone in the organisation and on its projects. People who join later get access too.",
  project: "Only the people added to this project itself, not the whole organisation.",
};

const count = (n: number) => (n === 1 ? "1 person" : `${n} people`);

export default function Access({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<AccessState | null>(null);
  const [kind, setKind] = useState<Kind>("person");
  const [value, setValue] = useState(""); // an email, or the id of an organisation or project
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (job: () => Promise<AccessState>) => {
    setBusy(true);
    setError("");
    try {
      setState(await job());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
    run(getAccess);
    return () => el.close();
  }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const added = await run(() =>
      addGrant(kind === "person" ? { kind, email: value.trim() } : { kind, id: Number(value) }),
    );
    if (added) setValue("");
  };

  const taken = (k: Kind, id: number) => !!state?.grants.some((g) => g.kind === k && g.target === id);
  const projects = state?.projects.filter((p) => !taken("project", p.id)) ?? [];
  const groups = [...new Set(projects.map((p) => p.organisation))];

  return (
    <dialog
      ref={dialog}
      className="dy-access"
      aria-labelledby="dy-access-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === dialog.current) onClose(); }} // the area around the window
    >
      <div className="dy-access-in">
        <div className="dy-access-head">
          <h2 id="dy-access-title">Who can use the diary</h2>
          <button type="button" className="dy-icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <p className="dy-note">
          Everyone here gets a diary of their own. They can&apos;t see your pages, and you can&apos;t see theirs.
        </p>

        {state && (
          <>
            <form className="dy-access-add" onSubmit={add}>
              <div className="dy-kinds" role="group" aria-label="Give access to">
                {KINDS.map((k) => (
                  <button key={k.id} type="button" aria-pressed={kind === k.id}
                    onClick={() => { setKind(k.id); setValue(""); setError(""); }}>
                    {k.label}
                  </button>
                ))}
              </div>
              <div className="dy-access-row">
                {kind === "person" ? (
                  <label className="dy-field">
                    Email
                    <input type="email" required list="dy-people" autoComplete="off" value={value}
                      onChange={(e) => setValue(e.target.value)} />
                    <datalist id="dy-people">
                      {state.people
                        .filter((p) => !state.grants.some((g) => g.kind === "person" && g.detail === p.email))
                        .map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
                    </datalist>
                  </label>
                ) : (
                  <label className="dy-field">
                    {kind === "organisation" ? "Organisation" : "Project"}
                    <select required value={value} onChange={(e) => setValue(e.target.value)}>
                      <option value="">Choose</option>
                      {kind === "organisation"
                        ? state.organisations.filter((o) => !taken("organisation", o.id)).map((o) => (
                            <option key={o.id} value={o.id}>{o.name}</option>
                          ))
                        : groups.map((g) => (
                            <optgroup key={g} label={g}>
                              {projects.filter((p) => p.organisation === g).map((p) => (
                                <option key={p.id} value={p.id}>{p.name}</option>
                              ))}
                            </optgroup>
                          ))}
                    </select>
                  </label>
                )}
                <button type="submit" className="dy-btn dy-main-btn" disabled={busy}>Give access</button>
              </div>
              <p className="dy-note">{HINT[kind]}</p>
            </form>

            <ul className="dy-grants">
              <li>
                <div className="dy-grant">
                  <span><strong>You</strong>{state.owner}</span>
                  <span className="dy-note">Always</span>
                </div>
              </li>
              {state.grants.map((g) => (
                <li key={g.id}>
                  <div className="dy-grant">
                    <span>
                      <strong>{g.name}</strong>
                      {g.kind === "person"
                        ? g.detail !== g.name && g.detail
                        : g.kind === "organisation" ? "Organisation" : `Project in ${g.detail}`}
                    </span>
                    <button type="button" className="dy-btn" disabled={busy}
                      aria-label={`Remove access for ${g.name}`} onClick={() => run(() => removeGrant(g.id))}>
                      Remove
                    </button>
                  </div>
                  {g.kind !== "person" && (
                    <div className="dy-grant-more">
                      <details>
                        <summary>{g.people.length ? count(g.people.length) : "Nobody yet"}</summary>
                        <ul>
                          {g.people.map((p) => <li key={p.email}>{p.name ? `${p.name}, ${p.email}` : p.email}</li>)}
                        </ul>
                      </details>
                      <label>
                        <input type="checkbox" checked={g.include_clients} disabled={busy}
                          onChange={(e) => { const on = e.target.checked; run(() => setClients(g.id, on)); }} />
                        Clients too
                      </label>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <p className="dy-note">
              Removing access closes the diary for them. Their pages are kept and come back if you let them in again.
            </p>
          </>
        )}
        <div role="alert">{error && <p className="dy-access-error">{error}</p>}</div>
        {!state && (error
          ? <button type="button" className="dy-btn" onClick={() => run(getAccess)}>Try again</button>
          : <p className="dy-note">Loading</p>)}
      </div>
    </dialog>
  );
}
