"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  fetchProjects,
  fetchProjectDetail,
  fetchProjectOrganisations,
  moveManualHours,
  hoursFromListItem,
  STAGE_LABEL,
  STAGE_COLOR,
  DELIVERABLE_STATUS_LABEL,
  DELIVERABLE_STATUS_COLOR,
  PAYMENT_STATUS_COLOR,
} from "@/app/new/project_api";
import { DeliverableBatchError, saveDeliverableBatch, updateDeliverable } from "@/app/new/manager_api";
import { formatMoney, formatDate, formatHours } from "@/app/new/projectdash/utils";
import type {
  ProjectListItem,
  ProjectDetail,
  DeliverableDetail,
  ProjectListParams,
  OrganisationOption,
  ProjectFinancials,
  FeeStage,
  FeeCalcSummary,
  ManualHoursEntry,
  DetailTab,
} from "@/app/new/projectdash/types";
import styles from "@/app/new/projectdash/project.module.css";
import ProjectQuantities from "@/components/project/ProjectQuantities";
import ProjectProgress from "@/components/project/ProjectProgress";

// ─── Badge ─────────────────────────────────────────────────────────────────

function Badge({ label, bg, text }: { label: string; bg: string; text: string }) {
  return (
    <span className={styles.badge} style={{ background: bg, color: text }}>
      {label}
    </span>
  );
}

// ─── Stat chip ───────────────────────────────────────────────────────────

function Stat({ label, value, sub, accent }: {
  label: string; value: string; sub?: string; accent?: string;
}) {
  return (
    <div className={styles.statChip}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue} style={accent ? { color: accent } : undefined}>
        {value}
      </span>
      {sub && <span className={styles.statSub}>{sub}</span>}
    </div>
  );
}

// ─── Progress bar ──────────────────────────────────────────────────────────

function ProgressBar({ pct, label, sublabel, color }: {
  pct: number; label: string; sublabel?: string; color?: string;
}) {
  const fill = color ?? (pct >= 100
    ? "linear-gradient(90deg,#43a047,#66bb6a)"
    : "linear-gradient(90deg,#1565c0,#42a5f5)");
  return (
    <div>
      <div className={styles.progressHeadRow}>
        <span className={styles.progressLabel}>{label}</span>
        <span className={styles.progressValue}>{sublabel ?? `${pct}%`}</span>
      </div>
      <div className={styles.progressTrack}>
        <div
          className={styles.progressFill}
          style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, background: fill }}
        />
      </div>
    </div>
  );
}

function progressColor(pct: number): string {
  if (pct >= 100) return "linear-gradient(90deg,#43a047,#66bb6a)";
  if (pct >= 50) return "linear-gradient(90deg,#f57f17,#ffca28)";
  return "linear-gradient(90deg,#e53935,#ef9a9a)";
}

// ─── Deliverable row ───────────────────────────────────────────────────────

const COMPLETED_BADGE = { bg: "#e8f5e9", text: "#2e7d32" };
const PAID_OPEN_BADGE = { bg: "#fff3e0", text: "#b45309" };
const OVERDUE_BADGE = { bg: "#fce4ec", text: "#c62828" };

/** Local "YYYY-MM-DD", comparable with the API's date strings. */
function todayISO(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

function isOverdue(d: DeliverableDetail): boolean {
  return !d.is_completed && !!d.end_date && d.end_date < todayISO();
}

/** Agreed with the client and paid for, but not completed. */
function paidButOpen(project: ProjectDetail): DeliverableDetail[] {
  const paid = new Set(
    project.financials?.feecalc?.stages?.filter((s) => s.status === "paid").map((s) => String(s.order)),
  );
  return project.deliverables.filter((d) => !d.is_internal && !d.is_completed && paid.has(d.stage));
}

/** Worklogs plus manual hours. */
const totalHours = (d: DeliverableDetail) => d.hours_logged + (d.manual_hours ?? 0);

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className={styles.infoLabel}>{label}</p>
      <p className={styles.infoValue}>{value}</p>
    </div>
  );
}

/** What went wrong with a save, with the reason for each field. */
function saveProblem(e: unknown): string {
  const reasons = e instanceof DeliverableBatchError ? e.errors.map((x) => x.message) : [];
  return [(e as Error).message, ...reasons].join(" ");
}

/** Change the name, stage and due date. */
function EditDetails({ d, supported, linked, projectId, onDone, onCancel }: {
  d: DeliverableDetail;
  supported?: DeliverableDetail;
  linked: DeliverableDetail[];
  projectId: number;
  onDone: (message: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(d.name);
  const [stage, setStage] = useState<string>(d.stage);
  const [due, setDue] = useState(d.end_date ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const newName = name.trim().replace(/\s+/g, " ");
  const change = {
    ...(newName !== d.name && { name: newName }),
    ...(stage !== d.stage && { stage }),
    ...(due !== (d.end_date ?? "") && { end_date: due || null }),
  };
  const changed = Object.keys(change).length > 0;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await saveDeliverableBatch(projectId, [{ id: d.id, ...change }], []);
    } catch (err) {
      setError(saveProblem(err));
      setSaving(false);
      return;
    }
    await onDone(`"${newName}" saved${stage !== d.stage ? `, now in Stage ${stage}` : ""}.`);
    onCancel(); // closes the form if the row is still on the page
  };

  return (
    <form className={styles.changeType} aria-label={`Edit ${d.name}`} onSubmit={save}>
      <label>
        Name
        <input value={name} maxLength={255} required disabled={saving} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className={styles.editPair}>
        <label>
          Stage
          <select value={stage} disabled={saving || !!supported} onChange={(e) => setStage(e.target.value)}>
            {(["1", "2", "3", "4", "5"] as const).map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select>
        </label>
        <label>
          {d.is_completed ? "End date" : "Due date"}
          <input type="date" value={due} disabled={saving} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      {supported && <p className={styles.manualEntryNote}>The stage follows {supported.name}, which it supports.</p>}
      {stage !== d.stage && linked.length > 0 && (
        <p className={styles.manualEntryNote}>
          Internal work for this moves with it: {linked.map((x) => x.name).join(", ")}.
        </p>
      )}
      <div>
        <button type="submit" className={styles.completeBtn} disabled={saving || !changed || !newName}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" className={styles.manualEntryChange} onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
      {error && <p role="alert" className={styles.completeError}>{error}</p>}
    </form>
  );
}

/** Client deliverables to choose from; "" is general internal work. */
function SupportsSelect({ label, value, options, disabled, onChange }: {
  label: string; value: string; options: DeliverableDetail[]; disabled: boolean; onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">Nothing (general internal work)</option>
        {options.map((x) => <option key={x.id} value={x.id}>Stage {x.stage} · {x.name}</option>)}
      </select>
    </label>
  );
}

/**
 * Confirm changing a deliverable between client and internal. Internal work
 * that supports it can't support an internal item, so it is moved in the same
 * save (all or nothing).
 */
function ChangeType({ d, all, linked, projectId, onDone, onCancel }: {
  d: DeliverableDetail;
  all: DeliverableDetail[];
  linked: DeliverableDetail[];
  projectId: number;
  onDone: (message: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [supports, setSupports] = useState("");
  const [linkedTo, setLinkedTo] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toInternal = !d.is_internal;
  const clients = all.filter((x) => !x.is_internal && x.id !== d.id);
  const supported = d.supports ? all.find((x) => x.id === d.supports) : undefined;
  const target = clients.find((x) => String(x.id) === supports);
  const sameStage = clients.filter((x) => x.stage === d.stage);
  const completesStage = toInternal && !d.is_completed
    && sameStage.length > 0 && sameStage.every((x) => x.is_completed);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveDeliverableBatch(projectId, [
        { id: d.id, is_internal: toInternal, supports: toInternal && supports ? Number(supports) : null },
        ...(toInternal ? linked : []).map((x) => ({ id: x.id, supports: linkedTo ? Number(linkedTo) : null })),
      ], []);
    } catch (e) {
      setError(saveProblem(e));
      setSaving(false);
      return;
    }
    await onDone(`"${d.name}" is now ${toInternal ? "internal" : "a client deliverable"}.`);
    onCancel(); // closes the form if the row is still on the page
  };

  return (
    <div className={styles.changeType} role="group" aria-label={`Change type of ${d.name}`}>
      <p className={styles.changeTypeTitle}>
        {toInternal ? "Make this internal?" : "Make this a client deliverable?"}
      </p>
      <ul>
        {toInternal ? (
          <>
            <li>It no longer counts in the client&apos;s Stage {d.stage} progress. Its hours and drawings stay.</li>
            {d.from_quote && <li className={styles.changeTypeWarn}>It comes from the client&apos;s fee quote, so the client expects it.</li>}
            {completesStage && (
              <li className={styles.changeTypeWarn}>
                It is the last open item in Stage {d.stage}; the stage will then show as completed.
              </li>
            )}
          </>
        ) : (
          <>
            <li>
              It will count in the client&apos;s Stage {d.stage} progress
              {d.is_completed ? ", as completed." : ", as not completed."}
            </li>
            {supported && (
              <li className={styles.changeTypeWarn}>
                It will no longer support {supported.name}, so its {formatHours(totalHours(d))} are not added there.
              </li>
            )}
          </>
        )}
      </ul>

      {toInternal && (
        <SupportsSelect
          label="Which client deliverable does it support?"
          value={supports} options={clients} disabled={saving} onChange={setSupports}
        />
      )}
      {target && target.stage !== d.stage && (
        <p className={styles.manualEntryNote}>It moves to Stage {target.stage}, with {target.name}.</p>
      )}

      {toInternal && linked.length > 0 && (
        <>
          <p className={styles.changeTypeWarn}>
            Internal work supports this: {linked.map((x) => x.name).join(", ")}. It has to be moved, because internal
            work can only support a client deliverable.
          </p>
          <SupportsSelect
            label={`What should ${linked.length === 1 ? "it" : "they"} support instead?`}
            value={linkedTo} options={clients} disabled={saving} onChange={setLinkedTo}
          />
        </>
      )}

      <div>
        <button type="button" className={styles.completeBtn} onClick={save} disabled={saving}>
          {saving ? "Saving…" : toInternal ? "Yes, make internal" : "Yes, make client"}
        </button>
        <button type="button" className={styles.manualEntryChange} onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
      {error && <p role="alert" className={styles.completeError}>{error}</p>}
    </div>
  );
}

function DeliverableRow({ d, all, projectId, stagePaid, canManage, onChanged, onSaved }: {
  d: DeliverableDetail;
  /** its stage is paid but it isn't completed */
  stagePaid: boolean;
  all: DeliverableDetail[];
  projectId: number;
  canManage: boolean;
  onChanged: () => Promise<void>;
  /** reload, and show what was saved: the row may have moved */
  onSaved: (message: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<"edit" | "type" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // internal work done for this deliverable, and what this one was done for
  const linked = all.filter((x) => x.supports === d.id);
  const linkedHours = linked.reduce((sum, x) => sum + totalHours(x), 0);
  const supported = d.supports ? all.find((x) => x.id === d.supports) : undefined;

  const toggleCompleted = async () => {
    const openLinked = linked.filter((x) => !x.is_completed);
    if (!d.is_completed && openLinked.length > 0 && !window.confirm(
      `Internal work is still open: ${openLinked.map((x) => x.name).join(", ")}. Mark "${d.name}" completed anyway?`,
    )) return;
    setSaving(true);
    setError(null);
    try {
      await updateDeliverable(d.id, { is_completed: !d.is_completed });
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const panelId = `deliverable-${d.id}`;
  const overdue = isOverdue(d);
  const statusCol = DELIVERABLE_STATUS_COLOR[d.status];
  const tasks = d.tasks ?? [];
  const people = d.hours_by_person ?? [];

  return (
    <div
      className={`${styles.deliverableItem} ${d.is_completed ? styles.deliverableItemDone : stagePaid ? styles.deliverableItemWarn : ""}`}
    >
      <button
        type="button"
        className={styles.deliverableRow}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
      >
        <span className={`${styles.doneMark} ${d.is_completed ? styles.doneMarkOn : ""}`} aria-hidden="true">
          {d.is_completed ? "✓" : ""}
        </span>
        <span className={styles.deliverableMain}>
          <span className={styles.deliverableName}>{d.name}</span>
          <span className={styles.deliverableDue}>
            {d.is_completed ? "Ended" : "Due"} {formatDate(d.end_date)}
            {supported && ` · Supports ${supported.name}`}
          </span>
        </span>
        <span className={styles.deliverableAssignee}>{d.assigned_to_display}</span>
        <span className={styles.deliverableBadges}>
          {stagePaid && <Badge label="Stage paid" bg={PAID_OPEN_BADGE.bg} text={PAID_OPEN_BADGE.text} />}
          {overdue && <Badge label="Overdue" bg={OVERDUE_BADGE.bg} text={OVERDUE_BADGE.text} />}
          {d.is_completed
            ? <Badge label="Completed" bg={COMPLETED_BADGE.bg} text={COMPLETED_BADGE.text} />
            : <Badge label={DELIVERABLE_STATUS_LABEL[d.status]} bg={statusCol.bg} text={statusCol.text} />}
        </span>
        <span className={styles.deliverableHours}>
          {totalHours(d) > 0 ? formatHours(totalHours(d)) : "—"}
          {linkedHours > 0 && <span className={styles.deliverableLinkedHours}>+{formatHours(linkedHours)} internal</span>}
        </span>
        <svg
          className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}
          width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"
        >
          <path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div id={panelId} className={styles.deliverableDetails}>
          <div className={styles.deliverableInfoGrid}>
            <Info
              label="Type"
              value={d.is_internal ? (supported ? "Internal" : "Internal (general)") : d.from_quote ? "Client (fee quote)" : "Client"}
            />
            <Info label="Completed" value={d.is_completed ? "Yes" : "No"} />
            <Info label="Status" value={DELIVERABLE_STATUS_LABEL[d.status]} />
            <Info label="Start" value={formatDate(d.start_date)} />
            <Info label={d.is_completed ? "End" : "Due"} value={formatDate(d.end_date)} />
            <Info label="Assigned to" value={d.assigned_to_display} />
            <Info label="Hours logged" value={formatHours(d.hours_logged)} />
            {!!d.manual_hours && <Info label="Manual hours" value={formatHours(d.manual_hours)} />}
            {linked.length > 0 && <Info label="Internal hours" value={formatHours(linkedHours)} />}
            {(linked.length > 0 || !!d.manual_hours) && (
              <Info label="Total hours" value={formatHours(totalHours(d) + linkedHours)} />
            )}
            {supported && <Info label="Supports" value={supported.name} />}
            {d.last_worked && <Info label="Last worked" value={formatDate(d.last_worked)} />}
            {d.validator_display && <Info label="Validated by" value={d.validator_display} />}
            {d.validation_date && <Info label="Validated on" value={formatDate(d.validation_date)} />}
          </div>

          {d.remarks && (
            <div>
              <p className={styles.infoLabel}>Remarks</p>
              <p className={styles.deliverableRemarks}>{d.remarks}</p>
            </div>
          )}

          {linked.length > 0 && (
            <div>
              <p className={styles.infoLabel}>Internal work for this</p>
              {linked.map((x) => (
                <div key={x.id} className={styles.deliverableSubRow}>
                  <span>{x.is_completed ? "✓ " : ""}{x.name}</span>
                  <span className={styles.deliverableSubMeta}>{formatHours(totalHours(x))}</span>
                </div>
              ))}
            </div>
          )}

          {tasks.length > 0 && (
            <div>
              <p className={styles.infoLabel}>
                Tasks ({tasks.filter((t) => t.is_completed).length}/{tasks.length} done)
              </p>
              {tasks.map((t) => (
                <div key={t.id} className={styles.deliverableSubRow}>
                  <span>{t.is_completed ? "✓ " : ""}{t.name} · {t.assigned_to}</span>
                  <span className={styles.deliverableSubMeta}>
                    {t.is_completed
                      ? `Done ${formatDate(t.completed_at)}`
                      : `${t.status_display} · Due ${formatDate(t.due_date)}`}
                  </span>
                </div>
              ))}
            </div>
          )}

          {people.length > 0 && (
            <div>
              <p className={styles.infoLabel}>Hours by person</p>
              {people.map((p, i) => (
                <div key={i} className={styles.deliverableSubRow}>
                  <span>{p.name}</span>
                  <span className={styles.deliverableSubMeta}>
                    {formatHours(p.hours)}
                    {!!p.manual && (p.manual >= p.hours ? " (manual)" : ` (${formatHours(p.manual)} manual)`)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {canManage && (
            <div>
              <button type="button" className={styles.completeBtn} onClick={toggleCompleted} disabled={saving}>
                {saving ? "Saving…" : d.is_completed ? "Mark not completed" : "Mark completed"}
              </button>
              {!panel && (
                <>
                  <button type="button" className={styles.manualEntryChange} onClick={() => setPanel("edit")} disabled={saving}>
                    Edit
                  </button>
                  <button type="button" className={styles.manualEntryChange} onClick={() => setPanel("type")} disabled={saving}>
                    {d.is_internal ? "Make client" : "Make internal"}
                  </button>
                </>
              )}
              {error && <p role="alert" className={styles.completeError}>{error}</p>}
              {panel === "edit" && (
                <EditDetails
                  d={d} supported={supported} linked={linked} projectId={projectId}
                  onDone={onSaved} onCancel={() => setPanel(null)}
                />
              )}
              {panel === "type" && (
                <ChangeType
                  d={d} all={all} linked={linked} projectId={projectId}
                  onDone={onSaved} onCancel={() => setPanel(null)}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Fee stage row ─────────────────────────────────────────────────────────

function FeeStageRow({ stage, currency }: { stage: FeeStage; currency: string }) {
  const col = PAYMENT_STATUS_COLOR[stage.payment_status];
  return (
    <div className={styles.feeStageRow}>
      <span className={styles.stageBubble}>{stage.order}</span>

      <div>
        <p className={styles.stageName}>{stage.stage_name}</p>
        <p className={styles.stageMeta}>
          {stage.stage_percentage}% of net fee
          {stage.invoice_number ? ` · Inv ${stage.invoice_number}` : ""}
          {stage.due_date ? ` · Due ${formatDate(stage.due_date)}` : ""}
        </p>
      </div>

      <span className={styles.feeStageBadge}>
        <Badge label={stage.payment_status_display} bg={col.bg} text={col.text} />
      </span>

      <div className={`${styles.stageAmountBlock} ${styles.feeStageAmountBlock ?? ""}`}>
        <p className={styles.stageAmount}>{formatMoney(stage.stage_fee, currency)}</p>
        {stage.collected_amount !== null && stage.payment_status === "collected" && (
          <p className={styles.stageCollectedDate}>✓ {formatDate(stage.collected_date)}</p>
        )}
      </div>
    </div>
  );
}

// ─── Fee calc panel (quote-derived fee, from feecalc app) ──────────────────

function FeeCalcPanel({ f }: { f: FeeCalcSummary }) {
  return (
    <div>
      <div className={styles.sectionHeadRow}>
        <p className={styles.sectionHeading} style={{ margin: 0 }}>Fee Collection (Quote)</p>
        <Badge
          label={f.status_display}
          bg={f.status === "completed" ? "#e8f5e9" : f.status === "cancelled" ? "#fce4ec" : "#f0f4ff"}
          text={f.status === "completed" ? "#2e7d32" : f.status === "cancelled" ? "#c62828" : "#1565c0"}
        />
      </div>

      <div className={styles.statGrid} style={{ marginBottom: 12 }}>
        <Stat label="Total Fee" value={formatMoney(f.final_fee, f.currency)} />
        <Stat label="Collected" value={formatMoney(f.total_paid, f.currency)} accent="#2e7d32" />
        <Stat
          label="Outstanding"
          value={formatMoney(f.total_outstanding, f.currency)}
          accent={f.total_outstanding > 0 ? "#e65100" : "#2e7d32"}
        />
      </div>

      <ProgressBar
        pct={f.completion_percentage}
        label="Collected"
        sublabel={`${formatMoney(f.total_paid, f.currency)} / ${formatMoney(f.final_fee, f.currency)} (${f.completion_percentage}%)`}
        color={progressColor(f.completion_percentage)}
      />
    </div>
  );
}

// ─── Manual hours entry ──────────────────────────────────────────────────

/** One entry; managers can move all or part of its hours to a deliverable. */
function ManualEntryRow({ e, project, onChanged }: {
  e: ManualHoursEntry; project: ProjectDetail; onChanged: () => Promise<void>;
}) {
  const total = Number(e.hours);
  const current = e.deliverable ? String(e.deliverable) : "";
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState(current);
  const [hours, setHours] = useState(String(total));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = Number(hours);
  const valid = amount >= 0.01 && amount <= total;
  const left = Math.round((total - amount) * 100) / 100;

  const start = () => {
    setTarget(current);
    setHours(String(total));
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await moveManualHours(project.id, e.id, target ? Number(target) : null, amount);
      await onChanged();
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.manualEntryRow}>
      <div>
        <span className={styles.manualEntryUser}>{e.user_display}</span>
        {e.remarks && <span className={styles.manualEntryRemark}>{e.remarks}</span>}
        {!editing && (
          <p className={styles.manualEntryFor}>
            {e.deliverable_name ?? "No deliverable yet"}
            {project.can_manage && (
              <button type="button" className={styles.manualEntryChange} onClick={start}>Change</button>
            )}
          </p>
        )}
        {editing && (
          <div className={styles.manualEntryEdit}>
            <label>
              Move
              <input
                type="number" min="0.01" max={total} step="any" value={hours}
                aria-label="Hours to move" disabled={saving}
                onChange={(ev) => setHours(ev.target.value)}
              />
              of {formatHours(total)} to
            </label>
            <select
              aria-label="Deliverable" value={target} disabled={saving}
              onChange={(ev) => setTarget(ev.target.value)}
            >
              <option value="">No deliverable yet</option>
              {project.deliverables.map((d) => (
                <option key={d.id} value={d.id}>
                  Stage {d.stage} · {d.name}{d.is_internal ? " (internal)" : ""}
                </option>
              ))}
            </select>
            <button
              type="button" className={styles.completeBtn} onClick={save}
              disabled={saving || !valid || target === current}
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button type="button" className={styles.manualEntryChange} onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </button>
            {!valid && <p className={styles.completeError}>Enter between 0.01 and {total} hours.</p>}
            {valid && left > 0 && target !== current && (
              <p className={styles.manualEntryNote}>
                {formatHours(left)} stays with {e.deliverable_name ?? "no deliverable"}.
              </p>
            )}
            {error && <p role="alert" className={styles.completeError}>{error}</p>}
          </div>
        )}
      </div>
      <span className={styles.manualEntryDate}>
        {formatDate(e.start_date)}
        {e.end_date && e.end_date !== e.start_date ? ` – ${formatDate(e.end_date)}` : ""}
      </span>
      <span className={styles.manualEntryHours}>{formatHours(total)}</span>
    </div>
  );
}

// ─── Financials panel ────────────────────────────────────────────────────

function FinancialsPanel({ f, project, onChanged }: {
  f: ProjectFinancials; project: ProjectDetail; onChanged: () => Promise<void>;
}) {
  const notLinked = f.hours.manual_entries.filter((e) => !e.deliverable).length;

  const [hoursExpanded, setHoursExpanded] = useState(false);
  const [billingExpanded, setBillingExpanded] = useState(false);

  return (
    <div className={styles.tabPanel}>
      {/* Hours */}
      <div>
        <p className={styles.sectionHeading}>Hours</p>
        <div className={styles.statGrid} style={{ marginBottom: 12 }}>
          <Stat label="Worklog" value={formatHours(f.hours.worklog_hours)} sub="from timesheets" />
          <Stat label="Manual" value={formatHours(f.hours.manual_hours)} sub="legacy entries" />
          <Stat label="Combined" value={formatHours(f.hours.combined_hours)} sub="total" accent="#1565c0" />
        </div>

        {f.hours.manual_entries.length > 0 && (
          <div>
            <button
              className={styles.accordionBtn}
              onClick={() => setHoursExpanded((v) => !v)}
              aria-expanded={hoursExpanded}
            >
              <svg
                className={`${styles.chevron} ${hoursExpanded ? styles.chevronOpen : ""}`}
                width="10" height="10" viewBox="0 0 10 10"
              >
                <path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {f.hours.manual_entries.length} manual {f.hours.manual_entries.length === 1 ? "entry" : "entries"}
              {notLinked > 0 && ` · ${notLinked} without a deliverable`}
            </button>

            {hoursExpanded && (
              <div className={styles.manualEntryList}>
                {f.hours.manual_entries.map((e) => (
                  <ManualEntryRow key={e.id} e={e} project={project} onChanged={onChanged} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className={styles.divider} />

      {/* Quote-derived fee (feecalc) */}
      {f.feecalc && (
        <>
          <FeeCalcPanel f={f.feecalc} />
          <div className={styles.divider} />
        </>
      )}

      {/* Fee setup (projectmoney) */}
      {f.fee_setup ? (
        <div>
          <div className={styles.sectionHeadRow}>
            <p className={styles.sectionHeading} style={{ margin: 0 }}>Fee Collection</p>
            <Badge
              label={f.fee_setup.status_display}
              bg={f.fee_setup.status === "completed" ? "#e8f5e9" : f.fee_setup.status === "cancelled" ? "#fce4ec" : "#f0f4ff"}
              text={f.fee_setup.status === "completed" ? "#2e7d32" : f.fee_setup.status === "cancelled" ? "#c62828" : "#1565c0"}
            />
          </div>

          <div className={styles.statGrid} style={{ marginBottom: 12 }}>
            <Stat label="Gross Fee" value={formatMoney(Number(f.fee_setup.gross_fee), f.fee_setup.currency)} />
            {Number(f.fee_setup.discount_amount) > 0 && (
              <Stat label="Discount" value={`– ${formatMoney(Number(f.fee_setup.discount_amount), f.fee_setup.currency)}`} accent="#c62828" />
            )}
            {Number(f.fee_setup.tax_amount) > 0 && (
              <Stat label="Tax" value={`+ ${formatMoney(Number(f.fee_setup.tax_amount), f.fee_setup.currency)}`} accent="#e65100" />
            )}
            <Stat label="Net Fee" value={formatMoney(Number(f.fee_setup.net_fee), f.fee_setup.currency)} accent="#1565c0" />
          </div>

          <div style={{ marginBottom: 12 }}>
            <ProgressBar
              pct={f.fee_setup.collection_percentage}
              label="Collection"
              sublabel={`${formatMoney(f.fee_setup.total_collected, f.fee_setup.currency)} / ${formatMoney(Number(f.fee_setup.net_fee), f.fee_setup.currency)} (${f.fee_setup.collection_percentage}%)`}
              color={progressColor(f.fee_setup.collection_percentage)}
            />
          </div>

          {f.fee_setup.total_outstanding > 0 && (
            <div className={styles.outstandingCallout} style={{ marginBottom: 12 }}>
              <span className={styles.outstandingLabel}>Outstanding</span>
              <span className={styles.outstandingValue}>
                {formatMoney(Number(f.fee_setup.total_outstanding), f.fee_setup.currency)}
              </span>
            </div>
          )}

          {f.fee_setup.stages.length > 0 && (
            <div>
              <div className={styles.sectionHeadRow} style={{ marginBottom: 8 }}>
                <span className={styles.statLabel} style={{ color: "#ccc" }}>Stages</span>
                <span className={styles.progressValue} style={{ color: "#bbb" }}>
                  {f.fee_setup.stages_collected_count} / {f.fee_setup.stages_total_count} collected
                </span>
              </div>
              <div className={styles.feeStageList}>
                {f.fee_setup.stages.map((s) => (
                  <FeeStageRow key={s.id} stage={s} currency={f.fee_setup!.currency} />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.noticeBox}>
          <p className={styles.noticeText}>No fee setup configured for this project</p>
        </div>
      )}

      {/* Billing cost vs revenue */}
      {f.comparison && (
        <>
          <div className={styles.divider} />
          <div>
            <p className={styles.sectionHeading}>Cost vs Revenue</p>
            <div className={styles.statGrid} style={{ marginBottom: 12 }}>
              <Stat
                label="Billing Cost"
                value={formatMoney(f.comparison.billing_cost, f.fee_setup?.currency ?? f.feecalc?.currency ?? "INR")}
                sub="hours × rate"
                accent="#e65100"
              />
              <Stat
                label="Revenue"
                value={formatMoney(f.comparison.revenue_collected, f.fee_setup?.currency ?? f.feecalc?.currency ?? "INR")}
                sub="collected"
                accent="#1565c0"
              />
              <Stat
                label="Difference"
                value={`${f.comparison.difference >= 0 ? "+" : ""}${formatMoney(f.comparison.difference, f.fee_setup?.currency ?? f.feecalc?.currency ?? "INR")}`}
                sub={f.comparison.margin_pct !== null ? `${f.comparison.margin_pct}% margin` : undefined}
                accent={f.comparison.difference >= 0 ? "#2e7d32" : "#c62828"}
              />
            </div>

            {f.billing_cost.breakdown.length > 0 && (
              <div>
                <button
                  className={styles.accordionBtn}
                  onClick={() => setBillingExpanded((v) => !v)}
                  aria-expanded={billingExpanded}
                >
                  <svg
                    className={`${styles.chevron} ${billingExpanded ? styles.chevronOpen : ""}`}
                    width="10" height="10" viewBox="0 0 10 10"
                  >
                    <path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  Per-member breakdown
                </button>

                {billingExpanded && (
                  <>
                    <div className={styles.billingHeaderRow}>
                      <span className={styles.billingHeaderCell}>Member</span>
                      <span className={`${styles.billingHeaderCell} ${styles.billingHeaderCellRight}`}>Hours</span>
                      <span className={`${styles.billingHeaderCell} ${styles.billingHeaderCellRight}`}>Rate</span>
                      <span className={`${styles.billingHeaderCell} ${styles.billingHeaderCellRight}`}>Cost</span>
                    </div>
                    <div className={styles.billingList}>
                      {f.billing_cost.breakdown.map((b, i) => (
                        <div key={i} className={styles.billingRow}>
                          <span className={styles.billingCellName}>{b.user}</span>
                          <span className={styles.billingCellHours}>{b.hours}h</span>
                          <span className={styles.billingCellRate}>
                            {b.rate !== null ? formatMoney(b.rate, b.currency) + "/h" : "—"}
                          </span>
                          <span
                            className={styles.billingCellCost}
                            style={{ color: b.cost !== null ? "#333" : "#ccc" }}
                          >
                            {b.cost !== null ? formatMoney(b.cost, b.currency) : "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Tab bar ─────────────────────────────────────────────────────────────

function TabBar({ active, onChange, hasFinancials }: {
  active: DetailTab; onChange: (t: DetailTab) => void; hasFinancials: boolean;
}) {
  const tabs: { key: DetailTab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "deliverables", label: "Deliverables" },
    ...(hasFinancials ? [{ key: "financials" as DetailTab, label: "Financials" }] : []),
  ];

  return (
    <div className={styles.tabBar}>
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`${styles.tabBtn} ${active === t.key ? styles.tabBtnActive : ""}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ─── Overview tab ──────────────────────────────────────────────────────────

function OverviewTab({ project }: { project: ProjectDetail }) {
  const profit = project.total_revenue - project.total_expenses;
  const pct = project.deliverable_count === 0
    ? 0
    : Math.round((project.delivered_count / project.deliverable_count) * 100);

  return (
    <div className={styles.tabPanel}>
      <div className={styles.statGrid}>
        <Stat label="Revenue" value={formatMoney(project.total_revenue, "INR")} />
        <Stat label="Expenses" value={formatMoney(project.total_expenses, "INR")} />
        <Stat label="Profit" value={formatMoney(profit, "INR")} accent={profit >= 0 ? "#2e7d32" : "#c62828"} />
        <Stat label="Hours" value={formatHours(project.total_hours)} sub="worklog only" />
        <Stat label="Done" value={`${project.delivered_count}/${project.deliverable_count}`} />
      </div>

      <ProgressBar pct={pct} label="Deliverable Progress" />

      <div className={styles.infoColumns}>
        {[
          {
            heading: "Client",
            rows: [
              { label: "Name", value: project.client_name },
              { label: "Location", value: project.location },
              { label: "Type", value: project.project_type },
            ],
          },
          {
            heading: "Timeline",
            rows: [
              { label: "Start", value: formatDate(project.start_date) },
              { label: "End", value: formatDate(project.end_date) },
              { label: "Billing", value: project.billing_type === "hourly" ? "Hourly" : "Percentage Share" },
            ],
          },
        ].map((col) => (
          <div key={col.heading}>
            <p className={styles.sectionHeading}>{col.heading}</p>
            <div className={styles.infoRows}>
              {col.rows.map((r) => (
                <div key={r.label}>
                  <p className={styles.infoLabel}>{r.label}</p>
                  <p className={styles.infoValue}>{r.value}</p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className={styles.divider} />
      <ProjectProgress projectId={project.id} title="Progress (% complete)" embedded />

      <div className={styles.divider} />
      <ProjectQuantities projectId={project.id} title="Area & quantities" embedded />

      {project.description && (
        <>
          <div className={styles.divider} />
          <div>
            <p className={styles.sectionHeading}>Description</p>
            <p className={styles.description}>{project.description}</p>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Deliverables tab ──────────────────────────────────────────────────────

type DeliverableFilter = "all" | "completed" | "progress" | "not_started" | "overdue" | "paid_open";

const DELIVERABLE_FILTERS: {
  key: DeliverableFilter; label: string; test: (d: DeliverableDetail) => boolean;
}[] = [
  { key: "all", label: "All", test: () => true },
  { key: "completed", label: "Completed", test: (d) => d.is_completed },
  { key: "progress", label: "In progress", test: (d) => !d.is_completed && d.status !== "not_started" },
  { key: "not_started", label: "Not started", test: (d) => !d.is_completed && d.status === "not_started" },
  { key: "overdue", label: "Overdue", test: isOverdue },
];

/** Fee share of a stage, and whether it can be billed. */
function StageBilling({ project, stage, done }: {
  project: ProjectDetail; stage: string; done: boolean;
}) {
  const fee = project.financials?.feecalc?.stages?.find((s) => String(s.order) === stage);
  const billed = fee && fee.status !== "pending";
  return (
    <>
      {fee && <span className={styles.stageFee}>{fee.percentage}% of fee</span>}
      {billed
        ? <Badge label={fee.status_display} bg="#e3f2fd" text="#1565c0" />
        : done && <Badge label="Ready to bill" bg={COMPLETED_BADGE.bg} text={COMPLETED_BADGE.text} />}
    </>
  );
}

function DeliverablesTab({ project, onChanged }: {
  project: ProjectDetail; onChanged: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<DeliverableFilter>("all");
  const internalItems = project.deliverables.filter((d) => d.is_internal);
  const clientItems = project.deliverables.filter((d) => !d.is_internal);
  const [showInternal, setInternalView] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // the switch is hidden when nothing is internal any more
  const internalView = showInternal && internalItems.length > 0;

  const showSaved = async (message: string) => {
    setNotice(message);
    try {
      await onChanged();
    } catch {
      setNotice(`${message} Reload the page to see it.`);
    }
  };

  if (project.deliverables.length === 0) return <p className={styles.emptyRow}>No deliverables yet</p>;

  const all = internalView ? internalItems : clientItems;
  const paidOpen = paidButOpen(project);
  const filters = [
    ...DELIVERABLE_FILTERS,
    ...(!internalView && paidOpen.length > 0
      ? [{ key: "paid_open" as const, label: "Paid, not completed", test: (d: DeliverableDetail) => paidOpen.includes(d) }]
      : []),
  ];
  const done = all.filter((d) => d.is_completed).length;
  const pct = all.length === 0 ? 0 : Math.round((done / all.length) * 100);
  // the last paid item may just have been completed, which takes its filter away
  const active = filters.find((f) => f.key === filter) ?? filters[0];
  const shown = all.filter(active.test);
  const stages = (["1", "2", "3", "4", "5"] as const).filter((s) => shown.some((d) => d.stage === s));

  return (
    <div className={styles.tabPanel}>
      {internalItems.length > 0 && (
        <div className={styles.tabBar} role="group" aria-label="Client or internal deliverables">
          {[
            { internal: false, label: `Client ${clientItems.length}` },
            { internal: true, label: `Internal ${internalItems.length}` },
          ].map((v) => (
            <button
              key={v.label}
              type="button"
              aria-pressed={internalView === v.internal}
              onClick={() => { setInternalView(v.internal); setFilter("all"); setNotice(null); }}
              className={`${styles.tabBtn} ${internalView === v.internal ? styles.tabBtnActive : ""}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      {notice && <p role="status" className={styles.typeNotice}>{notice}</p>}

      <ProgressBar pct={pct} label="Completed" sublabel={`${done} / ${all.length} (${pct}%)`} />

      <div className={styles.filterChips} role="group" aria-label="Filter deliverables">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={active.key === f.key}
            onClick={() => setFilter(f.key)}
            className={`${styles.filterChip} ${active.key === f.key ? styles.filterChipActive : ""}`}
          >
            {f.label} {all.filter(f.test).length}
          </button>
        ))}
      </div>

      {shown.length === 0 && <p className={styles.emptyRow}>{all.length === 0 ? "No client deliverables yet" : "No deliverables match this filter"}</p>}

      {stages.map((s) => {
        const inStage = all.filter((d) => d.stage === s);
        const open = internalView ? 0 : paidOpen.filter((d) => d.stage === s).length;
        return (
          <div key={s}>
            <div className={styles.sectionHeadRow} style={{ marginBottom: 8 }}>
              <span className={styles.stageHead}>
                <Badge label={STAGE_LABEL[s]} bg={STAGE_COLOR[s].bg} text={STAGE_COLOR[s].text} />
                {!internalView && (
                  <StageBilling project={project} stage={s} done={inStage.every((d) => d.is_completed)} />
                )}
                {open > 0 && (
                  <Badge label={`${open} not completed`} bg={PAID_OPEN_BADGE.bg} text={PAID_OPEN_BADGE.text} />
                )}
              </span>
              <span className={styles.progressValue}>
                {inStage.filter((d) => d.is_completed).length} / {inStage.length} completed
              </span>
            </div>
            <div className={styles.deliverableList}>
              {shown.filter((d) => d.stage === s).map((d) => (
                <DeliverableRow
                  key={d.id}
                  d={d}
                  all={project.deliverables}
                  projectId={project.id}
                  stagePaid={paidOpen.includes(d)}
                  canManage={project.can_manage ?? false}
                  onChanged={onChanged}
                  onSaved={showSaved}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Full detail panel ─────────────────────────────────────────────────────

function DetailPanel({ project, onChanged }: {
  project: ProjectDetail; onChanged: () => Promise<void>;
}) {
  const [tab, setTab] = useState<DetailTab>("overview");
  const stageCol = STAGE_COLOR[project.current_stage];
  const paidOpen = paidButOpen(project);
  const paidStages = [...new Set(paidOpen.map((d) => d.stage))].sort();

  return (
    <div className={styles.tabPanel}>
      <div>
        <div className={styles.detailHeaderRow}>
          <div>
            <h2 className={styles.detailName}>{project.name}</h2>
            <p className={styles.detailSub}>{project.organisation_name} · {project.location}</p>
          </div>
          <div className={styles.badgeRow}>
            <Badge label={STAGE_LABEL[project.current_stage]} bg={stageCol.bg} text={stageCol.text} />
            {project.is_completed && <Badge label="✓ Completed" bg="#e8f5e9" text="#2e7d32" />}
          </div>
        </div>
      </div>

      {paidOpen.length > 0 && (
        <p className={styles.paidWarning}>
          <strong>⚠ Paid but not completed:</strong>{" "}
          {paidStages.map((s) => `${paidOpen.filter((d) => d.stage === s).length} in Stage ${s}`).join(", ")}.
          {tab !== "deliverables" && (
            <button type="button" className={styles.manualEntryChange} onClick={() => setTab("deliverables")}>
              Show deliverables
            </button>
          )}
        </p>
      )}

      <TabBar active={tab} onChange={setTab} hasFinancials={project.financials !== null} />

      {tab === "overview" && <OverviewTab project={project} />}
      {tab === "deliverables" && <DeliverablesTab project={project} onChanged={onChanged} />}
      {tab === "financials" && project.financials && (
        <FinancialsPanel f={project.financials} project={project} onChanged={onChanged} />
      )}
    </div>
  );
}

// ─── Project card ──────────────────────────────────────────────────────────

function ProjectCard({ project, selected, onClick }: {
  project: ProjectListItem; selected: boolean; onClick: () => void;
}) {
  const hours = hoursFromListItem(project);
  const stageCol = STAGE_COLOR[project.current_stage];
  return (
    <button
      onClick={onClick}
      className={`${styles.projectCard} ${selected ? styles.projectCardSelected : ""}`}
    >
      <div className={styles.cardTopRow}>
        <span className={styles.cardName}>{project.name}</span>
        <span
          className={styles.badge}
          style={{ background: stageCol.bg, color: stageCol.text }}
        >
          {project.is_completed ? "✓ Done" : STAGE_LABEL[project.current_stage]}
        </span>
      </div>
      <p className={styles.cardMeta}>{project.client_name} · {project.location}</p>
      <div className={styles.cardStats}>
        <span>{project.agg_deliverable_count} deliverables</span>
        <span>{formatHours(hours)}</span>
        <span>{formatMoney(project.agg_revenue, "INR")}</span>
      </div>
    </button>
  );
}

// ─── Filter bar ────────────────────────────────────────────────────────────

function FilterBar({ orgs, params, onChange }: {
  orgs: OrganisationOption[]; params: ProjectListParams;
  onChange: (p: ProjectListParams) => void;
}) {
  return (
    <div className={styles.filterBar}>
      <div className={styles.searchBox}>
        <svg className={styles.searchIcon} width="14" height="14" viewBox="0 0 16 16" fill="none">
          <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" strokeWidth="1.5" />
          <line x1="10.5" y1="10.5" x2="14" y2="14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          className={styles.searchInput}
          value={params.q ?? ""}
          onChange={(e) => onChange({ ...params, q: e.target.value })}
          placeholder="Search projects…"
        />
        {params.q && (
          <button className={styles.clearBtn} onClick={() => onChange({ ...params, q: "" })} aria-label="Clear search">
            ×
          </button>
        )}
      </div>

      <select
        className={styles.select}
        value={params.org_id ?? ""}
        onChange={(e) => onChange({ ...params, org_id: e.target.value ? Number(e.target.value) : undefined })}
      >
        <option value="">All Orgs</option>
        {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>

      <select
        className={styles.select}
        value={params.stage ?? ""}
        onChange={(e) => onChange({ ...params, stage: (e.target.value || undefined) as ProjectListParams["stage"] })}
      >
        <option value="">All Stages</option>
        {(["1", "2", "3", "4", "5"] as const).map((s) => (
          <option key={s} value={s}>{STAGE_LABEL[s]}</option>
        ))}
      </select>

      <select
        className={styles.select}
        value={params.is_completed === undefined ? "" : params.is_completed ? "true" : "false"}
        onChange={(e) => onChange({ ...params, is_completed: e.target.value === "" ? undefined : e.target.value === "true" })}
      >
        <option value="">All Status</option>
        <option value="false">In Progress</option>
        <option value="true">Completed</option>
      </select>
    </div>
  );
}

// ─── Skeletons ─────────────────────────────────────────────────────────────

function Skeleton({ w, h }: { w?: string; h?: string }) {
  return <div className={styles.skeleton} style={{ width: w ?? "100%", height: h ?? "14px" }} />;
}

function ListSkeleton() {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className={styles.skeletonCard}>
          <Skeleton h="14px" w="75%" />
          <Skeleton h="10px" w="50%" />
          <Skeleton h="10px" w="60%" />
        </div>
      ))}
    </>
  );
}

function DetailSkeleton() {
  return (
    <div className={styles.skeletonDetailCard}>
      <Skeleton h="22px" w="55%" />
      <Skeleton h="12px" w="35%" />
      <div className={styles.skeletonStatsRow}>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className={styles.skeletonStat}>
            <Skeleton h="10px" w="50%" />
            <Skeleton h="20px" w="70%" />
          </div>
        ))}
      </div>
      <Skeleton h="6px" />
      {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} h="44px" />)}
    </div>
  );
}

// ─── Main page ─────────────────────────────────────────────────────────────

const MOBILE_BREAKPOINT = 768;

export default function ProjectsPage() {
  const [orgs, setOrgs] = useState<OrganisationOption[]>([]);
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [params, setParams] = useState<ProjectListParams>({});
  const [debouncedParams, setDebouncedParams] = useState<ProjectListParams>({});
  const [listLoading, setListLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const mainRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track viewport width via matchMedia so layout logic never reads
  // window.innerWidth mid-render (which caused mismatched/broken mobile UI).
  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    fetchProjectOrganisations().then(setOrgs).catch(() => {});
  }, []);

  const handleParamChange = (p: ProjectListParams) => {
    setParams(p);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedParams(p), 320);
  };

  const selectProject = useCallback((id: number) => {
    setSelectedId(id);
    setDetailLoading(true);
    setDetail(null);
    fetchProjectDetail(id)
      .then((d) => { setDetail(d); setDetailLoading(false); })
      .catch(() => setDetailLoading(false));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    setListError(null);
    fetchProjects(debouncedParams)
      .then((data) => {
        if (cancelled) return;
        setProjects(data);
        setListLoading(false);
        if (data.length > 0 && !selectedId && !isMobile) {
          selectProject(data[0].id);
        }
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setListError(e.message);
        setListLoading(false);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedParams]);

  /** Refresh the open project in place, keeping the tab and open rows. */
  const reloadDetail = async () => {
    if (!detail) return;
    const fresh = await fetchProjectDetail(detail.id);
    setDetail((current) => (current?.id === fresh.id ? fresh : current));
  };

  const handleCardClick = (id: number) => {
    selectProject(id);
    if (isMobile) setMobileDetailOpen(true);
    setTimeout(() => mainRef.current?.scrollTo({ top: 0, behavior: "smooth" }), 50);
  };

  const handleBack = () => setMobileDetailOpen(false);

  return (
    <div className={styles.page}>
      {/* Top bar */}
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title}>Projects</h1>
          <p className={styles.subtitle}>{projects.length} results</p>
        </div>
        <div className={styles.filterSlot}>
          <FilterBar orgs={orgs} params={params} onChange={handleParamChange} />
        </div>
      </header>

      {/* Body */}
      <div className={`${styles.body} ${isMobile && mobileDetailOpen ? styles.mobileDetailOpen : ""}`}>
        {/* List */}
        <aside className={styles.sidebar}>
          {listError && <div className={styles.errorBox}>{listError}</div>}

          {listLoading ? (
            <ListSkeleton />
          ) : projects.length === 0 ? (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon}>🔍</div>
              <p className={styles.emptyText}>No projects found</p>
            </div>
          ) : (
            projects.map((p, i) => (
              <div key={p.id} className={styles.cardEnter} style={{ animationDelay: `${i * 30}ms` }}>
                <ProjectCard project={p} selected={selectedId === p.id} onClick={() => handleCardClick(p.id)} />
              </div>
            ))
          )}
        </aside>

        {/* Detail */}
        <main ref={mainRef} className={styles.main}>
          {isMobile && mobileDetailOpen && (
            <button onClick={handleBack} className={styles.mobileBackBtn}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" />
              </svg>
              Back to projects
            </button>
          )}

          {detailLoading ? (
            <DetailSkeleton />
          ) : detail ? (
            <div className={`${styles.detailCard} ${styles.detailEnter}`}>
              <DetailPanel project={detail} onChanged={reloadDetail} />
            </div>
          ) : (
            <div className={styles.detailPlaceholder}>
              <svg width="48" height="48" viewBox="0 0 48 48" fill="none" style={{ opacity: 0.4 }}>
                <rect x="6" y="6" width="36" height="36" rx="8" stroke="#bbb" strokeWidth="2" />
                <line x1="14" y1="18" x2="34" y2="18" stroke="#bbb" strokeWidth="2" strokeLinecap="round" />
                <line x1="14" y1="24" x2="28" y2="24" stroke="#bbb" strokeWidth="2" strokeLinecap="round" />
                <line x1="14" y1="30" x2="24" y2="30" stroke="#bbb" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <p className={styles.detailPlaceholderText}>Select a project to view details</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}