// app/issues/AccountabilityParts.tsx
//
// Everything about WHO has to solve an issue:
//   AccountabilitySummaryPanel — list page: "you have N to solve" for everyone,
//                                plus a per-person table for organisation admins
//   AccountabilitySection      — detail page: who is accountable, transfer, history
"use client";

import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { AccountabilitySummary, AssigneeOption, getAssignableUsers } from "./issueApi";
import { Issue } from "./issueTypes";

// ---------------------------------------------------------------------------
// List page
// ---------------------------------------------------------------------------

export interface AccountableFilter {
  id: number;
  name: string;
}

interface AccountabilitySummaryPanelProps {
  summary: AccountabilitySummary;
  activeId: number | null;
  /** null clears the filter. */
  onSelect: (person: AccountableFilter | null) => void;
}

export function AccountabilitySummaryPanel({ summary, activeId, onSelect }: AccountabilitySummaryPanelProps) {
  const [showPeople, setShowPeople] = useState(false);
  const { me, people, unassigned } = summary;
  const showingMine = activeId === me.user_id;

  return (
    <section className="accountability-panel">
      <div className="accountability-mine">
        <span className="accountability-count">{me.to_solve}</span>
        <div className="accountability-mine-text">
          <strong>
            {me.to_solve === 0
              ? "You have no issues to solve"
              : `${me.to_solve === 1 ? "issue" : "issues"} for you to solve`}
          </strong>
          <span>
            {me.open} open · {me.in_progress} in progress · {me.high} high priority
            {me.overdue > 0 && <em className="accountability-overdue"> · {me.overdue} overdue</em>}
          </span>
        </div>
        <div className="accountability-buttons">
          <button
            type="button"
            className={`btn-outline ${showingMine ? "active" : ""}`}
            aria-pressed={showingMine}
            onClick={() => onSelect(showingMine ? null : { id: me.user_id, name: "you" })}
          >
            <i className="ti ti-user-check" /> My issues
          </button>
          {people && (
            <button
              type="button"
              className="btn-outline"
              aria-expanded={showPeople}
              onClick={() => setShowPeople((v) => !v)}
            >
              <i className="ti ti-users" /> Everyone
              <i className={`ti ti-chevron-${showPeople ? "up" : "down"}`} />
            </button>
          )}
        </div>
      </div>

      {people && showPeople && (
        <div className="accountability-table-wrap">
          <table className="accountability-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>To solve</th>
                <th>Open</th>
                <th>In progress</th>
                <th>High</th>
                <th>Overdue</th>
                <th>Finished</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.user_id} className={activeId === p.user_id ? "active" : ""}>
                  <td>
                    <button
                      type="button"
                      className="accountability-person"
                      title={`Show issues ${p.name} is accountable for`}
                      onClick={() => onSelect(activeId === p.user_id ? null : { id: p.user_id, name: p.name })}
                    >
                      {p.name}
                      {p.user_id === me.user_id && " (You)"}
                    </button>
                  </td>
                  <td><strong>{p.to_solve}</strong></td>
                  <td>{p.open}</td>
                  <td>{p.in_progress}</td>
                  <td>{p.high}</td>
                  <td className={p.overdue > 0 ? "accountability-overdue" : ""}>{p.overdue}</td>
                  <td>{p.finished}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {unassigned > 0 && (
            <p className="accountability-note">
              {unassigned} unresolved {unassigned === 1 ? "issue has" : "issues have"} nobody accountable
              (the person&apos;s account was removed).
            </p>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Detail page
// ---------------------------------------------------------------------------

function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err) && err.response?.data && typeof err.response.data === "object") {
    const text = Object.values(err.response.data as Record<string, unknown>).flat().join(" ");
    if (text) return text;
  }
  return "Failed to transfer. Please try again.";
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

interface AccountabilitySectionProps {
  issue: Issue;
  currentUserId?: number | null;
  onAssign: (userId: number, note: string) => Promise<void>;
}

export function AccountabilitySection({ issue, currentUserId, onAssign }: AccountabilitySectionProps) {
  const [transferring, setTransferring] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [people, setPeople] = useState<AssigneeOption[]>([]);
  const [loadingPeople, setLoadingPeople] = useState(false);
  const [userId, setUserId] = useState<number | "">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const isMe = !!currentUserId && issue.assignedToId === currentUserId;
  const finished = issue.status === "Resolved" || issue.status === "Closed";
  const log = issue.accountabilityLog || [];

  useEffect(() => {
    if (!transferring) return;
    let cancelled = false;
    setLoadingPeople(true);
    getAssignableUsers({ issue: issue.id })
      .then((opts) => { if (!cancelled) setPeople(opts); })
      .finally(() => { if (!cancelled) setLoadingPeople(false); });
    return () => { cancelled = true; };
  }, [transferring, issue.id]);

  const close = () => {
    setTransferring(false);
    setUserId("");
    setNote("");
    setError(null);
  };

  const handleTransfer = async () => {
    if (!userId || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await onAssign(userId, note.trim());
      close();
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const options = people.filter((p) => p.id !== issue.assignedToId);

  return (
    <div className="accountable-box">
      <div className="accountable-row">
        <i className="ti ti-user-check" />
        <div className="accountable-who">
          <span className="accountable-label">{finished ? "Was accountable" : "Accountable"}</span>
          <strong>
            {issue.assignedTo || "Nobody"}
            {isMe && " (You)"}
          </strong>
        </div>
        {log.length > 0 && (
          <button
            type="button"
            className="btn-outline small"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((v) => !v)}
          >
            <i className="ti ti-history" /> History ({log.length})
          </button>
        )}
        {issue.canAssign && !transferring && (
          <button type="button" className="btn-outline small" onClick={() => setTransferring(true)}>
            <i className="ti ti-arrows-exchange" /> Transfer
          </button>
        )}
      </div>

      {issue.canAssign && transferring && (
        <div className="accountable-form">
          <div className="form-field">
            <label htmlFor="accountable-user">Transfer to</label>
            <select
              id="accountable-user"
              className="field-select"
              value={userId}
              onChange={(e) => setUserId(e.target.value ? Number(e.target.value) : "")}
              disabled={loadingPeople || saving}
            >
              <option value="">{loadingPeople ? "Loading people…" : "Select a person…"}</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}{p.id === currentUserId ? " (You)" : ""}
                </option>
              ))}
            </select>
            {!loadingPeople && options.length === 0 && (
              <span className="file-hint">Nobody else has access to this issue.</span>
            )}
          </div>
          <div className="form-field">
            <label htmlFor="accountable-note">Note (optional)</label>
            <input
              id="accountable-note"
              className="field-input"
              value={note}
              maxLength={500}
              placeholder="Why, or what is left to do"
              onChange={(e) => setNote(e.target.value)}
              disabled={saving}
            />
          </div>
          <div className="accountable-form-actions">
            <button type="button" className="btn-outline small" onClick={close} disabled={saving}>Cancel</button>
            <button type="button" className="btn-primary small" onClick={handleTransfer} disabled={!userId || saving}>
              <i className={`ti ${saving ? "ti-loader" : "ti-check"}`} /> {saving ? "Transferring…" : "Transfer"}
            </button>
          </div>
          {error && <p className="accountable-error" role="alert">{error}</p>}
        </div>
      )}

      {showHistory && log.length > 0 && (
        <ul className="accountable-history">
          {log.map((entry) => (
            <li key={entry.id}>
              <span>
                {entry.from || "Nobody"} <i className="ti ti-arrow-right" /> <strong>{entry.to || "Removed user"}</strong>
              </span>
              <span className="accountable-history-meta">
                by {entry.changedBy || "Removed user"}, {formatDate(entry.created)}
              </span>
              {entry.note && <span className="accountable-history-note">{entry.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
