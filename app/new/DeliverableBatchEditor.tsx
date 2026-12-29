"use client";
// Edit all deliverables of a project in one table: rename, move stage, mark
// client/internal, link internal work, due dates, completion, add many.
// Nothing is saved until "Save"; the server then saves all rows or none.

import { useEffect, useMemo, useState } from "react";
import {
  fetchDeliverableRows,
  saveDeliverableBatch,
  DeliverableBatchError,
  type DeliverableRowData,
  type DeliverableChange,
} from "@/app/new/manager_api";
import { DELIVERABLE_TEMPLATES } from "@/app/new/deliverable_utils";

const C = {
  bg: "#12141f",
  panel: "#1a1d2e",
  line: "rgba(255,255,255,0.1)",
  t1: "#f1f5f9",
  t2: "#a9b6c9",
  t3: "#8292a8",
  ac: "#6366f1",
  acText: "#a5b0ff",
  green: "#34d399",
  amber: "#fbbf24",
  red: "#f87171",
};
const font = "'DM Sans',sans-serif";
const field: React.CSSProperties = {
  background: "rgba(255,255,255,0.05)",
  border: `1px solid ${C.line}`,
  borderRadius: 6,
  padding: "6px 8px",
  fontSize: 13,
  color: C.t1,
  width: "100%",
  boxSizing: "border-box",
  fontFamily: font,
  colorScheme: "dark",
};
const cell: React.CSSProperties = { padding: "5px 6px", verticalAlign: "top" };
const button = (primary = false, disabled = false): React.CSSProperties => ({
  padding: "7px 12px",
  borderRadius: 7,
  border: `1px solid ${primary ? C.ac : C.line}`,
  background: primary ? C.ac : "transparent",
  color: primary ? "#fff" : C.t1,
  fontSize: 12.5,
  fontWeight: 600,
  fontFamily: font,
  cursor: disabled ? "default" : "pointer",
  opacity: disabled ? 0.45 : 1,
});

const STAGES = ["1", "2", "3", "4", "5"];
const SUGGESTED = Array.from(
  new Set(DELIVERABLE_TEMPLATES.flatMap((t) => t.items.map((i) => i.name))),
);

type Values = Pick<
  DeliverableRowData,
  "name" | "stage" | "is_internal" | "supports" | "end_date" | "is_completed"
>;
interface Row extends Values {
  /** the id, or "new-…" for a row not saved yet */
  key: string;
  id: number | null;
  hours: number;
}

const KEYS = ["name", "stage", "is_internal", "supports", "end_date", "is_completed"] as const;
const toRow = (d: DeliverableRowData): Row => ({ ...d, key: String(d.id) });
const optionStyle = { background: C.panel };

export default function DeliverableBatchEditor({
  projectId,
  projectName,
  onClose,
  onSaved,
}: {
  projectId: number;
  projectName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saved, setSaved] = useState<Row[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState(false);
  const [search, setSearch] = useState("");

  // add many
  const [adding, setAdding] = useState(false);
  const [names, setNames] = useState("");
  const [addStage, setAddStage] = useState("1");
  const [addInternal, setAddInternal] = useState(false);
  const [addSupports, setAddSupports] = useState<number | null>(null);
  const [newCount, setNewCount] = useState(0);

  function show(list: DeliverableRowData[]) {
    setSaved(list.map(toRow));
    setRows(list.map(toRow));
    setSelected(new Set());
    setErrors({});
    setReview(false);
  }

  useEffect(() => {
    let live = true;
    fetchDeliverableRows(projectId)
      .then((list) => live && show(list))
      .catch((e: Error) => live && setMessage({ ok: false, text: e.message }))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [projectId]);

  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const savedByKey = useMemo(() => new Map(saved.map((r) => [r.key, r])), [saved]);
  const clients = rows.filter((r) => r.id !== null && !r.is_internal);
  const stageOf = (r: Row) =>
    (r.supports !== null && byId.get(r.supports)?.stage) || r.stage;

  const fieldsChanged = (r: Row) => {
    const old = savedByKey.get(r.key);
    if (!old) return [...KEYS];
    // the stage of linked work follows the client deliverable by itself
    return KEYS.filter((k) => r[k] !== old[k] && !(k === "stage" && r.supports !== null));
  };
  const changed = rows.filter((r) => fieldsChanged(r).length > 0);
  const dirty = changed.length > 0;

  function edit(keys: Iterable<string>, change: Partial<Values>) {
    const set = new Set(keys);
    setRows((all) =>
      all.map((r) => {
        if (!set.has(r.key)) return r;
        const next = { ...r, ...change };
        if (!next.is_internal) next.supports = null;
        return next;
      }),
    );
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !set.has(k))));
    setReview(false);
  }

  function addRows() {
    const target = addInternal && addSupports !== null ? byId.get(addSupports) : undefined;
    const list = names.split("\n").map((n) => n.trim()).filter(Boolean);
    const added: Row[] = list.map((name, i) => ({
      key: `new-${newCount + i}`,
      id: null,
      // "Checking" alone could exist only once per stage
      name:
        target && !name.toLowerCase().includes(target.name.toLowerCase())
          ? `${name} – ${target.name}`
          : name,
      stage: target ? target.stage : addStage,
      is_internal: addInternal,
      supports: target ? target.id : null,
      end_date: null,
      is_completed: false,
      hours: 0,
    }));
    setRows((r) => [...added, ...r]);
    setNewCount((n) => n + list.length);
    setNames("");
    setAdding(false);
    setReview(false);
  }

  async function save() {
    const news = changed.filter((r) => r.id === null);
    const values = (r: Row, keys: readonly (typeof KEYS)[number][]) =>
      Object.fromEntries(keys.map((k) => [k, r[k]])) as DeliverableChange;
    setSaving(true);
    setMessage(null);
    try {
      const result = await saveDeliverableBatch(
        projectId,
        changed
          .filter((r) => r.id !== null)
          .map((r) => ({ id: r.id as number, ...values(r, fieldsChanged(r)) })),
        news.map((r) => values(r, KEYS)),
      );
      show(result.rows);
      setMessage({ ok: true, text: `Saved: ${result.updated} changed, ${result.created} added.` });
      onSaved();
    } catch (e) {
      if (e instanceof DeliverableBatchError) {
        const map: Record<string, string> = {};
        for (const { row, message: text } of e.errors) {
          const at = String(row).startsWith("new-")
            ? news[Number(String(row).slice(4))]?.key
            : String(row);
          if (at) map[at] = map[at] ? `${map[at]} ${text}` : text;
        }
        setErrors(map);
        setReview(false);
        setSearch("");
      }
      setMessage({
        ok: false,
        text: e instanceof DeliverableBatchError && e.errors.length
          ? "Nothing was saved. Fix the rows marked in red and save again."
          : (e as Error).message,
      });
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (!dirty || window.confirm("Close without saving your changes?")) onClose();
  }

  const describe = (r: Row) => {
    const old = savedByKey.get(r.key);
    const type = (x: Row) =>
      x.supports !== null
        ? `Internal, supports ${byId.get(x.supports)?.name ?? "?"}`
        : x.is_internal ? "Internal" : "Client";
    if (!old) return `New · Stage ${stageOf(r)} · ${type(r)}${r.is_completed ? " · Completed" : ""}`;
    const out: string[] = [];
    if (r.name !== old.name) out.push(`renamed to "${r.name}"`);
    if (stageOf(r) !== old.stage) out.push(`Stage ${old.stage} → ${stageOf(r)}`);
    if (type(r) !== type(old)) out.push(`${type(old)} → ${type(r)}`);
    if (r.end_date !== old.end_date) out.push(`due ${old.end_date ?? "none"} → ${r.end_date ?? "none"}`);
    if (r.is_completed !== old.is_completed) out.push(r.is_completed ? "completed" : "reopened");
    return out.join(" · ");
  };

  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = rows.filter((r) => terms.every((t) => r.name.toLowerCase().includes(t)));
  const allTicked = visible.length > 0 && visible.every((r) => selected.has(r.key));
  const ticked = rows.filter((r) => selected.has(r.key));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit all deliverables of ${projectName}`}
      onKeyDown={(e) => e.key === "Escape" && close()}
      style={{
        position: "fixed", inset: 0, zIndex: 1000, background: C.bg, color: C.t1,
        display: "flex", flexDirection: "column", fontFamily: font,
      }}
    >
      <datalist id="deliverable-names">
        {SUGGESTED.map((n) => <option key={n} value={n} />)}
      </datalist>

      {/* header */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "12px 16px", borderBottom: `1px solid ${C.line}` }}>
        <div style={{ flex: "1 1 200px" }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{projectName}</div>
          <div style={{ fontSize: 12, color: C.t2 }}>
            {rows.length} deliverables{dirty ? ` · ${changed.length} not saved` : ""}
          </div>
        </div>
        <input
          autoFocus aria-label="Search" placeholder="Search…" value={search}
          onChange={(e) => setSearch(e.target.value)} style={{ ...field, width: 170 }}
        />
        <button onClick={() => setAdding((a) => !a)} style={button()}>+ Add many</button>
        <button
          onClick={() => setReview((r) => !r)} disabled={!dirty || saving}
          style={button(!review, !dirty || saving)}
        >
          {review ? "Back to editing" : "Review changes"}
        </button>
        {review && (
          <button onClick={save} disabled={saving} style={button(true, saving)}>
            {saving ? "Saving…" : `Save ${changed.length}`}
          </button>
        )}
        <button onClick={close} disabled={saving} style={button(false, saving)}>Close</button>
      </div>

      {message && (
        <div role="status" style={{ padding: "8px 16px", fontSize: 13, color: message.ok ? C.green : C.red }}>
          {message.text}
        </div>
      )}

      {/* add many */}
      {adding && !review && (
        <div style={{ padding: "12px 16px", borderBottom: `1px solid ${C.line}`, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
          <textarea
            aria-label="Names, one per line" placeholder="Names, one per line" rows={4} value={names}
            onChange={(e) => setNames(e.target.value)} style={{ ...field, flex: "2 1 260px", width: "auto", resize: "vertical" }}
          />
          <select
            aria-label="Type of new deliverables" value={addInternal ? "internal" : "client"}
            onChange={(e) => setAddInternal(e.target.value === "internal")} style={{ ...field, width: 110 }}
          >
            <option style={optionStyle} value="client">Client</option>
            <option style={optionStyle} value="internal">Internal</option>
          </select>
          {addInternal && (
            <select
              aria-label="New deliverables support" value={addSupports ?? ""}
              onChange={(e) => setAddSupports(e.target.value ? Number(e.target.value) : null)} style={{ ...field, width: 220 }}
            >
              <option style={optionStyle} value="">General (whole project)</option>
              {clients.map((c) => <option style={optionStyle} key={c.key} value={c.id as number}>Supports: {c.name}</option>)}
            </select>
          )}
          {!(addInternal && addSupports !== null) && (
            <select
              aria-label="Stage of new deliverables" value={addStage}
              onChange={(e) => setAddStage(e.target.value)} style={{ ...field, width: 100 }}
            >
              {STAGES.map((s) => <option style={optionStyle} key={s} value={s}>Stage {s}</option>)}
            </select>
          )}
          <button onClick={addRows} disabled={!names.trim()} style={button(true, !names.trim())}>Add to table</button>
        </div>
      )}

      {/* actions for ticked rows */}
      {ticked.length > 0 && !review && (
        <div style={{ padding: "8px 16px", borderBottom: `1px solid ${C.line}`, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", background: "rgba(99,102,241,0.12)" }}>
          <span style={{ fontSize: 13 }}>{ticked.length} ticked:</span>
          <select
            aria-label="Move ticked to stage" value=""
            onChange={(e) => e.target.value && edit(selected, { stage: e.target.value })} style={{ ...field, width: 130 }}
          >
            <option style={optionStyle} value="">Move to stage…</option>
            {STAGES.map((s) => <option style={optionStyle} key={s} value={s}>Stage {s}</option>)}
          </select>
          <button style={button()} onClick={() => edit(selected, { is_internal: true })}>Internal</button>
          <button style={button()} onClick={() => edit(selected, { is_internal: false })}>Client</button>
          <button style={button()} onClick={() => edit(selected, { is_completed: true })}>Completed</button>
          <button style={button()} onClick={() => edit(selected, { is_completed: false })}>Not completed</button>
          <label style={{ fontSize: 12.5, color: C.t2, display: "flex", alignItems: "center", gap: 6 }}>
            Due
            <input type="date" onChange={(e) => e.target.value && edit(selected, { end_date: e.target.value })} style={{ ...field, width: 140 }} />
          </label>
          <button style={button()} onClick={() => edit(selected, { end_date: null })}>Clear due</button>
        </div>
      )}

      <div style={{ flex: 1, overflow: "auto", padding: "8px 16px 24px" }}>
        {loading ? (
          <p style={{ color: C.t2, fontSize: 13 }}>Loading…</p>
        ) : review ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {changed.map((r) => (
              <li key={r.key} style={{ padding: "9px 0", borderBottom: `1px solid ${C.line}`, fontSize: 13 }}>
                <strong>{savedByKey.get(r.key)?.name ?? r.name}</strong>
                <div style={{ color: C.t2, marginTop: 2 }}>{describe(r)}</div>
              </li>
            ))}
          </ul>
        ) : (
          <table style={{ width: "100%", minWidth: 900, borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: C.t3, fontSize: 12 }}>
                <th style={{ ...cell, width: 26 }}>
                  <input
                    type="checkbox" aria-label="Tick all" checked={allTicked}
                    onChange={() => setSelected(allTicked ? new Set() : new Set(visible.map((r) => r.key)))}
                  />
                </th>
                <th style={cell}>Name</th>
                <th style={{ ...cell, width: 94 }}>Stage</th>
                <th style={{ ...cell, width: 104 }}>Type</th>
                <th style={{ ...cell, width: 200 }}>Supports</th>
                <th style={{ ...cell, width: 142 }}>Due</th>
                <th style={{ ...cell, width: 80 }}>Completed</th>
                <th style={{ ...cell, width: 74, textAlign: "right" }}>Hours</th>
                <th style={{ ...cell, width: 64 }} />
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const isNew = r.id === null;
                const isChanged = fieldsChanged(r).length > 0;
                const error = errors[r.key];
                const linked = r.supports !== null;
                const one = [r.key];
                return (
                  <tr
                    key={r.key}
                    style={{
                      borderTop: `1px solid ${C.line}`,
                      background: error ? "rgba(248,113,113,0.12)" : isChanged ? "rgba(251,191,36,0.09)" : undefined,
                    }}
                  >
                    <td style={{ ...cell, paddingTop: 12 }}>
                      <input
                        type="checkbox" aria-label={`Tick ${r.name}`} checked={selected.has(r.key)}
                        onChange={() => setSelected((s) => {
                          const n = new Set(s);
                          if (!n.delete(r.key)) n.add(r.key);
                          return n;
                        })}
                      />
                    </td>
                    <td style={cell}>
                      <input
                        aria-label="Name" list="deliverable-names" value={r.name} maxLength={255}
                        onChange={(e) => edit(one, { name: e.target.value })} style={field}
                      />
                      {error && <div style={{ color: C.red, fontSize: 12, marginTop: 3 }}>{error}</div>}
                    </td>
                    <td style={cell}>
                      <select
                        aria-label={`Stage of ${r.name}`} value={stageOf(r)} disabled={linked}
                        title={linked ? "Follows the deliverable it supports" : undefined}
                        onChange={(e) => edit(one, { stage: e.target.value })} style={{ ...field, opacity: linked ? 0.55 : 1 }}
                      >
                        {STAGES.map((s) => <option style={optionStyle} key={s} value={s}>Stage {s}</option>)}
                      </select>
                    </td>
                    <td style={cell}>
                      <select
                        aria-label={`Type of ${r.name}`} value={r.is_internal ? "internal" : "client"}
                        onChange={(e) => edit(one, { is_internal: e.target.value === "internal" })}
                        style={{ ...field, color: r.is_internal ? C.amber : C.t1 }}
                      >
                        <option style={optionStyle} value="client">Client</option>
                        <option style={optionStyle} value="internal">Internal</option>
                      </select>
                    </td>
                    <td style={cell}>
                      {r.is_internal && (
                        <select
                          aria-label={`${r.name} supports`} value={r.supports ?? ""}
                          onChange={(e) => {
                            const id = e.target.value ? Number(e.target.value) : null;
                            // unlinking keeps the stage it was shown in
                            edit(one, { supports: id, ...(id === null ? { stage: stageOf(r) } : {}) });
                          }}
                          style={field}
                        >
                          <option style={optionStyle} value="">General</option>
                          {clients.filter((c) => c.key !== r.key).map((c) => (
                            <option style={optionStyle} key={c.key} value={c.id as number}>{c.name}</option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td style={cell}>
                      <input
                        type="date" aria-label={`Due date of ${r.name}`} value={r.end_date ?? ""}
                        onChange={(e) => edit(one, { end_date: e.target.value || null })} style={field}
                      />
                    </td>
                    <td style={{ ...cell, paddingTop: 12, textAlign: "center" }}>
                      <input
                        type="checkbox" aria-label={`${r.name} completed`} checked={r.is_completed}
                        onChange={(e) => edit(one, { is_completed: e.target.checked })}
                      />
                    </td>
                    <td style={{ ...cell, paddingTop: 12, textAlign: "right", color: C.t2 }}>{r.hours || "—"}</td>
                    <td style={{ ...cell, paddingTop: 10 }}>
                      {isChanged && (
                        <button
                          onClick={() => {
                            const old = savedByKey.get(r.key);
                            if (old) edit(one, old);
                            else setRows((all) => all.filter((x) => x.key !== r.key));
                          }}
                          style={{ background: "none", border: "none", color: C.acText, fontSize: 12, cursor: "pointer", padding: 0, fontFamily: font }}
                        >
                          {isNew ? "Remove" : "Undo"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {!loading && !review && visible.length === 0 && (
          <p style={{ color: C.t2, fontSize: 13 }}>{rows.length ? "No matches." : "No deliverables yet. Use “Add many”."}</p>
        )}
      </div>
    </div>
  );
}
