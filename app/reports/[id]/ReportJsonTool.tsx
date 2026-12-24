"use client";

/* app/reports/[id]/ReportJsonTool.tsx
 *
 * Copy a report (or one section) as JSON, let an AI (or you) edit it, paste it
 * back, validate it against the CURRENT report, then apply it through the
 * normal section API calls (no new backend endpoint needed).
 *
 * COPY  : sections (id, title, content), the list of uploaded images (id,
 *         caption, ready-made reference) and instructions for the AI.
 *
 * PASTE : matched by id
 *   {id, title?, content?}   existing section: only the fields you send change
 *   {id, delete: true}       delete that section
 *   {title, content, after?} no id = new section; "after" is the id of the
 *                            section it should follow (omit = add at the end)
 *   Sections you leave out are never changed or deleted.
 *
 * IMAGES: pictures are files (binary), so JSON cannot create them. A section
 * refers to an uploaded image as ![caption](img:ID). The AI may place, move,
 * reuse or remove those references. Every img:ID is checked against the
 * report's real images. To add a NEW picture, use + Image on the page, or send it in the
 * JSON itself (a prepared .json file, not something a chat AI can write):
 *   "newImages": [{"key": "plan", "caption": "Site plan", "data": "data:image/png;base64,..."}]
 * and refer to it in the text as ![Site plan](img:new-plan). Applying uploads
 * the pictures first, then swaps each new-KEY for the real image id.
 */
import { useEffect, useState } from "react";

export type Section = { id: number; report: number; title: string; content: string; order: number };
export type ReportImage = { id: number; url: string; caption: string; markdown: string };
export type ReportMeta = {
  id: number;
  title: string;
  organisation_name: string;
  project_name: string | null;
};
export type Api = (path: string, init?: RequestInit) => Promise<Response>;

type Row = Record<string, unknown>;

const TITLE_MAX = 200; // ReportSection.title max_length
const CONTENT_MAX = 100_000;

// ── helpers ───────────────────────────────────────────────────────────────

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/** Accepts raw JSON, ```json fenced JSON, or JSON surrounded by chatter. */
function extractJson(text: string): string {
  const t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return fence[1].trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  return a >= 0 && b > a ? t.slice(a, b + 1) : t;
}

const refIds = (text: string): Set<number> => {
  const out = new Set<number>();
  for (const m of text.matchAll(/\(img:(\d+)\)/g)) out.add(Number(m[1]));
  return out;
};

function lineDelta(before: string, after: string) {
  const counts = new Map<string, number>();
  for (const l of before.split("\n")) counts.set(l, (counts.get(l) ?? 0) + 1);
  let add = 0;
  for (const l of after.split("\n")) {
    const c = counts.get(l) ?? 0;
    if (c > 0) counts.set(l, c - 1);
    else add++;
  }
  let rem = 0;
  counts.forEach((v) => (rem += v));
  return { add, rem };
}

// ── COPY ──────────────────────────────────────────────────────────────────

const AI_INSTRUCTIONS = [
  "You are editing a project report written in Markdown (Quarto flavour). 'sections' holds the report text. Do what 'request' asks, then reply with ONE JSON object only (no commentary, no markdown fences).",
  "Reply with {\"format\": \"modelflick-report\", \"version\": 1, \"report\": {\"id\": <same report id>}, \"sections\": [...]}. Put in 'sections' ONLY the sections you change, add or delete. Sections you leave out are never changed or deleted.",
  "CHANGE an existing section: include its 'id' exactly as given, plus ONLY the fields that change ('title' and/or 'content'). 'content' is the FULL new text of that section, not a diff. Never change or invent an id.",
  "ADD a new section: NO 'id'. Include 'title' and 'content'. Optionally add 'after': the id of the existing section it should follow. Without 'after' it is added at the end.",
  "DELETE a section only if the request says so: {\"id\": <id>, \"delete\": true}.",
  "'content' is Markdown: headings (start each section with a ## heading), lists, GFM tables, **bold**. Do NOT include a YAML front-matter block (--- ... ---). The report title, subtitle and date are added automatically. Keep any numbering style already used in the headings unless asked to change it.",
  "IMAGES: refer to an uploaded image ONLY as ![caption](img:ID) using an id listed in 'images' (the 'use' field gives the exact text). You may move, reuse or remove these references. Never invent an image id and never use a URL or file path. You cannot create or delete images: if the request needs a picture that is not in 'images', write a line like \"> TODO: add image of the site plan\" instead.",
  "COLOURED TEXT is written [some text]{.red}. Allowed names: red, orange, green, blue, purple, grey. Keep existing ones unless asked to change them.",
  "Code chunks such as ```{python} are NOT executed when the report is exported, so do not add them. Use plain Markdown tables and text.",
  "Keep facts, numbers and placeholders such as [●] exactly as they are unless the request changes them. Never invent figures, costs, dates or quotations.",
  "'title' is at most 200 characters.",
  "Leave 'request', 'instructions', 'images', 'outline' and 'sectionsNote' out of your reply.",
];

export function buildReportJson(
  report: ReportMeta,
  sections: Section[],
  images: ReportImage[],
  onlySectionId?: number
) {
  const ordered = [...sections].sort((a, b) => a.order - b.order || a.id - b.id);
  const listed = onlySectionId ? ordered.filter((s) => s.id === onlySectionId) : ordered;
  return {
    format: "modelflick-report",
    version: 1,
    request: onlySectionId
      ? "Edit the section below as described here: <<WRITE YOUR CHANGE HERE>>"
      : "Edit the report as described here: <<WRITE YOUR CHANGE HERE>>",
    instructions: AI_INSTRUCTIONS,
    report: {
      id: report.id,
      title: report.title,
      organisation: report.organisation_name,
      project: report.project_name,
    },
    images: images.map((i) => ({
      id: i.id,
      caption: i.caption,
      use: `![${i.caption}](img:${i.id})`,
    })),
    outline: ordered.map((s) => ({ id: s.id, title: s.title })),
    sectionsNote: onlySectionId
      ? "Only one section is listed. 'outline' shows all section titles for context."
      : `All ${listed.length} sections are listed.`,
    sections: listed.map((s) => ({ id: s.id, title: s.title, content: s.content })),
  };
}

// ── VALIDATE ──────────────────────────────────────────────────────────────

export type NewImage = { key: string; caption: string; data: string };

export type ReportOps = {
  images: NewImage[];
  patches: { section: Section; patch: { title?: string; content?: string } }[];
  adds: { title: string; content: string; afterId: number | null }[];
  deletes: Section[];
};

export type ReportValidation = {
  ok: boolean;
  errors: string[];
  notes: string[];
  changes: string[];
  summary?: string;
  ops?: ReportOps;
  hasChanges: boolean;
};

const KNOWN_KEYS = new Set([
  "format",
  "version",
  "request",
  "instructions",
  "report",
  "images",
  "newImages",
  "outline",
  "sectionsNote",
  "sections",
]);

const NEW_IMAGE_DATA = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
const NEW_IMAGE_MAX = 10 * 1024 * 1024; // MAX_IMAGE_MB in reports/serializers.py

function readNewImages(raw: unknown, errors: string[]): NewImage[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    errors.push('"newImages" must be an array.');
    return [];
  }
  const out: NewImage[] = [];
  raw.forEach((row, i) => {
    const { key, caption, data } = (row ?? {}) as Row;
    const tag = `newImages[${i}]`;
    if (typeof key !== "string" || !/^[\w-]+$/.test(key))
      errors.push(`${tag}: "key" must use only letters, digits, - and _.`);
    else if (out.some((x) => x.key === key)) errors.push(`${tag}: key "${key}" appears twice.`);
    else if (typeof data !== "string" || !NEW_IMAGE_DATA.test(data))
      errors.push(`${tag}: "data" must be a base64 PNG, JPEG, WebP or GIF data URL.`);
    else if (data.length * 0.75 > NEW_IMAGE_MAX) errors.push(`${tag}: the picture is over 10 MB.`);
    else out.push({ key, caption: typeof caption === "string" ? caption.trim().slice(0, 255) : key, data });
  });
  return out;
}

function toFile(img: NewImage): File {
  const [head, body] = img.data.split(",");
  const type = head.slice(5, head.indexOf(";"));
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new File([bytes], `${img.key}.${type.split("/")[1]}`, { type });
}

function checkContent(
  content: string,
  tag: string,
  imageIds: Set<number>,
  newKeys: Set<string>,
  errors: string[],
  notes: string[]
) {
  if (content.length > CONTENT_MAX)
    errors.push(`${tag}: content is too long (max ${CONTENT_MAX.toLocaleString()} characters).`);

  const fm = content.match(/^\s*---\s*\n[\s\S]*?\n---\s*(\n|$)/);
  if (fm && /^[A-Za-z][\w-]*\s*:/m.test(fm[0]))
    errors.push(
      `${tag}: content starts with a YAML front-matter block (--- ... ---). Remove it; title, date and formats are added automatically.`
    );

  const missing = [...content.matchAll(/\(img:new-([\w-]+)\)/g)].map((m) => m[1]).filter((k) => !newKeys.has(k));
  if (missing.length) errors.push(`${tag}: no picture with key ${missing.join(", ")} in "newImages".`);

  const bad = content.match(/\(img:(?!\d+\)|new-[\w-]+\))[^)\n]*\)/g);
  if (bad) errors.push(`${tag}: malformed image reference ${bad[0]}. Use ![caption](img:ID) with a number.`);

  const unknown = [...refIds(content)].filter((x) => !imageIds.has(x));
  if (unknown.length)
    errors.push(
      `${tag}: image id ${unknown.join(", ")} does not exist in this report. Use only ids from "images" (upload new pictures with + Image).`
    );

  const ext = content.match(/!\[[^\]]*\]\((?!img:)[^)\s]+/g);
  if (ext)
    notes.push(
      `${tag}: ${ext.length} image link(s) are not uploaded report images and may not appear in the export. Upload with + Image and use img:ID.`
    );

  if (/^```\{/m.test(content))
    notes.push(`${tag}: contains an executable code chunk. Code is not run when the report is exported.`);
}

export function validateReportJson(
  text: string,
  report: ReportMeta,
  sections: Section[],
  images: ReportImage[],
  dirtyCount: number
): ReportValidation {
  const errors: string[] = [];
  const notes: string[] = [];
  const changes: string[] = [];
  const fail = (e: string[]): ReportValidation => ({
    ok: false,
    errors: e,
    notes,
    changes: [],
    hasChanges: false,
  });

  if (dirtyCount > 0)
    return fail(["You have unsaved section edits. Save them first, then paste (the paste would overwrite them)."]);

  // 1 ── parse
  let raw: unknown;
  try {
    raw = JSON.parse(extractJson(text));
  } catch (e) {
    return fail([`Not valid JSON: ${(e as Error).message}`]);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail(["Top level must be a JSON object."]);
  const obj = raw as Row;

  const extras = Object.keys(obj).filter((k) => !KNOWN_KEYS.has(k));
  if (extras.length) notes.push(`Ignored extra top-level key(s): ${extras.join(", ")}. Only "sections" is used.`);

  const rep = obj.report;
  if (rep && typeof rep === "object" && (rep as Row).id !== undefined && Number((rep as Row).id) !== report.id)
    return fail(["This JSON was copied from a different report. Copy this report again and retry."]);

  if (!Array.isArray(obj.sections)) return fail(['Expected a "sections" array.']);
  if (obj.sections.length === 0) return fail(['The "sections" array is empty.']);

  // 2 ── sections
  const byId = new Map(sections.map((s) => [s.id, s]));
  const imageIds = new Set(images.map((i) => i.id));
  const newImages = readNewImages(obj.newImages, errors);
  const newKeys = new Set(newImages.map((i) => i.key));
  newImages.forEach((i) => changes.push(`Upload image “${i.caption}”`));
  const ops: ReportOps = { images: newImages, patches: [], adds: [], deletes: [] };
  const seen = new Set<number>();
  const deletedIds = new Set<number>();
  const finalContent = new Map<number, string>(sections.map((s) => [s.id, s.content]));
  const addedContent: string[] = [];

  (obj.sections as unknown[]).forEach((row, i) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      errors.push(`sections[${i}] is not an object.`);
      return;
    }
    const r = row as Row;
    const id = num(r.id);

    // existing section
    if (id !== null) {
      const s = byId.get(id);
      if (!s) {
        errors.push(`sections[${i}]: id ${id} is not a section of this report (it may have been removed).`);
        return;
      }
      if (seen.has(id)) {
        errors.push(`sections[${i}]: id ${id} appears twice.`);
        return;
      }
      seen.add(id);
      const tag = `“${s.title || `Section ${id}`}”`;

      if (r.delete === true) {
        if (r.title !== undefined || r.content !== undefined)
          notes.push(`${tag}: delete is true, so the other fields were ignored.`);
        ops.deletes.push(s);
        deletedIds.add(id);
        finalContent.delete(id);
        changes.push(`Delete ${tag}`);
        return;
      }

      const patch: { title?: string; content?: string } = {};
      const parts: string[] = [];

      if (r.title !== undefined) {
        if (typeof r.title !== "string") errors.push(`${tag}: title must be text.`);
        else if (r.title.length > TITLE_MAX) errors.push(`${tag}: title is longer than ${TITLE_MAX} characters.`);
        else if (r.title !== s.title) {
          patch.title = r.title;
          parts.push(`rename to “${r.title}”`);
        }
      }
      if (r.content !== undefined) {
        if (typeof r.content !== "string") errors.push(`${tag}: content must be text.`);
        else {
          checkContent(r.content, tag, imageIds, newKeys, errors, notes);
          if (r.content !== s.content) {
            const d = lineDelta(s.content, r.content);
            patch.content = r.content;
            finalContent.set(id, r.content);
            parts.push(`content changed (+${d.add} / −${d.rem} lines)`);
            if (!r.content.trim()) notes.push(`${tag}: the new content is empty.`);
          }
        }
      }
      if (parts.length) {
        ops.patches.push({ section: s, patch });
        changes.push(`Edit ${tag}: ${parts.join(", ")}`);
      }
      return;
    }

    // new section
    if (typeof r.content !== "string" || !r.content.trim()) {
      errors.push(`sections[${i}]: a new section needs "content" (or an "id" to edit an existing section).`);
      return;
    }
    let title: string;
    if (typeof r.title === "string" && r.title.trim()) title = r.title.trim();
    else {
      const h = r.content.match(/^#{1,6}\s+(.+)$/m);
      title = h ? h[1].trim() : "New section";
    }
    const tag = `“${title}”`;
    if (title.length > TITLE_MAX) {
      errors.push(`${tag}: title is longer than ${TITLE_MAX} characters.`);
      return;
    }
    checkContent(r.content, tag, imageIds, newKeys, errors, notes);

    let afterId: number | null = null;
    if (r.after !== undefined && r.after !== null) {
      const a = num(r.after);
      if (a === null || !byId.has(a)) errors.push(`${tag}: "after" ${String(r.after)} is not a section id of this report.`);
      else afterId = a;
    }
    ops.adds.push({ title, content: r.content, afterId });
    addedContent.push(r.content);
    changes.push(
      `Add ${tag}${afterId !== null ? ` after “${byId.get(afterId)?.title || afterId}”` : " at the end"}`
    );
  });

  ops.adds.forEach((a) => {
    if (a.afterId !== null && deletedIds.has(a.afterId))
      errors.push(`“${a.title}”: "after" points at a section that this paste deletes.`);
  });

  if (errors.length) return fail(errors);

  // 3 ── soft checks: images no longer used anywhere
  const before = new Set<number>();
  sections.forEach((s) => refIds(s.content).forEach((x) => before.add(x)));
  const after = new Set<number>();
  finalContent.forEach((c) => refIds(c).forEach((x) => after.add(x)));
  addedContent.forEach((c) => refIds(c).forEach((x) => after.add(x)));
  const orphaned = [...before].filter((x) => !after.has(x));
  if (orphaned.length)
    notes.push(`Image id ${orphaned.join(", ")} is no longer used in any section (the files stay stored).`);

  const hasChanges = ops.patches.length + ops.adds.length + ops.deletes.length > 0;
  const summary = hasChanges
    ? `${ops.patches.length} edited, ${ops.adds.length} added, ${ops.deletes.length} deleted${
        newImages.length ? `, ${newImages.length} image${newImages.length === 1 ? "" : "s"} uploaded` : ""
      }.`
    : "No changes compared with the current report.";

  return { ok: true, errors: [], notes, changes, summary, ops, hasChanges };
}

// ── APPLY ─────────────────────────────────────────────────────────────────

export async function applyReportOps(
  api: Api,
  reportId: number,
  sections: Section[],
  ops: ReportOps
): Promise<{ done: number; failed: string[] }> {
  let done = 0;
  const failed: string[] = [];

  const run = async (label: string, fn: () => Promise<Response>) => {
    try {
      const res = await fn();
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          msg = JSON.stringify(await res.json()).slice(0, 200);
        } catch {
          /* keep the status */
        }
        failed.push(`${label}: ${msg}`);
      } else done++;
    } catch (e) {
      failed.push(`${label}: ${(e as Error).message}`);
    }
  };

  // 0. pictures first: the text needs their ids. If one fails, change nothing else.
  const refs = new Map<string, string>();
  for (const img of ops.images) {
    await run(`Upload ${img.caption}`, async () => {
      const fd = new FormData();
      fd.append("image", toFile(img));
      fd.append("caption", img.caption);
      const res = await api(`/docs/${reportId}/upload_image/`, { method: "POST", body: fd });
      if (res.ok) refs.set(img.key, String((await res.clone().json()).id));
      return res;
    });
  }
  if (failed.length) return { done, failed };
  const withIds = (text: string) =>
    text.replace(/\(img:new-([\w-]+)\)/g, (all, key: string) => (refs.has(key) ? `(img:${refs.get(key)})` : all));

  // final order: current order, minus deletions, new sections inserted after their anchor
  const deleted = new Set(ops.deletes.map((s) => s.id));
  const seq: string[] = [...sections]
    .sort((a, b) => a.order - b.order || a.id - b.id)
    .filter((s) => !deleted.has(s.id))
    .map((s) => `s${s.id}`);
  const lastAfter = new Map<number, string>();
  ops.adds.forEach((a, k) => {
    const key = `n${k}`;
    if (a.afterId === null) seq.push(key);
    else {
      const anchor = lastAfter.get(a.afterId) ?? `s${a.afterId}`;
      seq.splice(seq.indexOf(anchor) + 1, 0, key);
      lastAfter.set(a.afterId, key);
    }
  });

  // 1. deletions
  for (const s of ops.deletes) await run(`Delete ${s.title || s.id}`, () => api(`/sections/${s.id}/`, { method: "DELETE" }));

  // 2. new sections (already at their final position)
  for (let k = 0; k < ops.adds.length; k++) {
    const a = ops.adds[k];
    await run(`Add ${a.title}`, () =>
      api(`/sections/`, {
        method: "POST",
        body: JSON.stringify({
          report: reportId,
          title: a.title,
          content: withIds(a.content),
          order: seq.indexOf(`n${k}`),
        }),
      })
    );
  }

  // 3. edits, plus any order shifts the insertions caused
  const patchMap = new Map<number, Row>();
  ops.patches.forEach(({ section, patch }) => {
    patchMap.set(section.id, patch.content === undefined ? { ...patch } : { ...patch, content: withIds(patch.content) });
  });
  sections.forEach((s) => {
    if (deleted.has(s.id)) return;
    const idx = seq.indexOf(`s${s.id}`);
    if (s.order !== idx) patchMap.set(s.id, { ...(patchMap.get(s.id) ?? {}), order: idx });
  });
  for (const [id, patch] of patchMap) {
    const label = sections.find((s) => s.id === id)?.title || `section ${id}`;
    await run(`Update ${label}`, () => api(`/sections/${id}/`, { method: "PATCH", body: JSON.stringify(patch) }));
  }

  return { done, failed };
}

// ── DIALOG ────────────────────────────────────────────────────────────────

const btn: React.CSSProperties = { padding: "4px 12px" };

export default function ReportJsonTool({
  report,
  sections,
  images,
  dirtyCount,
  api,
  onChanged,
  onNotice,
  onClose,
}: {
  report: ReportMeta;
  sections: Section[];
  images: ReportImage[];
  dirtyCount: number;
  api: Api;
  onChanged: () => Promise<unknown>;
  onNotice: (msg: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ReportValidation | null>(null);
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const validate = () => {
    setFailures([]);
    setResult(validateReportJson(text, report, sections, images, dirtyCount));
  };

  async function apply() {
    if (!result?.ok || !result.ops || !result.hasChanges) return;
    setBusy(true);
    const r = await applyReportOps(api, report.id, sections, result.ops);
    try {
      await onChanged();
    } catch {
      /* the page shows its own error if the refresh fails */
    }
    setBusy(false);
    if (r.failed.length === 0) {
      onNotice(`Applied ${r.done} change${r.done === 1 ? "" : "s"} to the report.`);
      onClose();
    } else {
      setFailures(r.failed);
      setResult(null);
    }
  }

  return (
    <div
      onClick={() => !busy && onClose()}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15,23,42,0.4)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 50,
      }}
    >
      <div
        role="dialog"
        aria-label="Paste report JSON"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          color: "#111",
          borderRadius: 8,
          width: "100%",
          maxWidth: 760,
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 10px 30px rgba(0,0,0,0.25)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 20px",
            borderBottom: "1px solid #ddd",
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18 }}>Paste report JSON</h2>
          <button onClick={onClose} disabled={busy} aria-label="Close">
            ✕
          </button>
        </div>

        <div style={{ padding: "14px 20px", overflowY: "auto", flex: 1, fontSize: 14 }}>
          <p style={{ margin: "0 0 10px", color: "#555", fontSize: 12 }}>
            Use <strong>Copy for AI</strong> on the report or on one section, ask the AI for your changes, then paste its
            reply here. Sections are matched by <code>id</code>. Sections you leave out are not changed or deleted. Pictures
            are referenced as <code>![caption](img:ID)</code> and checked against this report&apos;s uploaded images.
            Nothing is saved until you press Apply.
          </p>

          {dirtyCount > 0 && (
            <p style={{ background: "#fff8e1", border: "1px solid #f0d58a", padding: "6px 10px", fontSize: 12 }}>
              You have {dirtyCount} unsaved section{dirtyCount === 1 ? "" : "s"}. Save {dirtyCount === 1 ? "it" : "them"}{" "}
              before validating.
            </p>
          )}

          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setResult(null);
              setFailures([]);
            }}
            rows={12}
            spellCheck={false}
            placeholder='{ "sections": [ { "id": 1, "content": "…" } ] }'
            style={{ width: "100%", fontFamily: "monospace", fontSize: 12, boxSizing: "border-box" }}
          />

          {failures.length > 0 && (
            <div role="alert" style={{ background: "#fdecea", border: "1px solid #f5b5ae", padding: "8px 12px", marginTop: 10, fontSize: 12 }}>
              <strong>Some changes could not be saved. The rest were applied; the report has been refreshed.</strong>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {failures.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </div>
          )}

          {result && result.notes.length > 0 && (
            <div style={{ background: "#fff8e1", border: "1px solid #f0d58a", padding: "8px 12px", marginTop: 10, fontSize: 12 }}>
              <strong>Notes</strong>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {result.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          {result && !result.ok && (
            <div style={{ background: "#fdecea", border: "1px solid #f5b5ae", padding: "8px 12px", marginTop: 10, fontSize: 12, maxHeight: 200, overflowY: "auto" }}>
              <strong>
                {result.errors.length} problem{result.errors.length === 1 ? "" : "s"} found. Nothing was changed:
              </strong>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {result.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          {result?.ok && (
            <div style={{ background: "#e8f5e9", border: "1px solid #a5d6a7", padding: "8px 12px", marginTop: 10, fontSize: 12 }}>
              <strong>✓ Valid. {result.summary}</strong>
              {result.changes.length > 0 && (
                <ul style={{ margin: "4px 0 0", paddingLeft: 18, maxHeight: 200, overflowY: "auto" }}>
                  {result.changes.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            padding: "12px 20px",
            borderTop: "1px solid #ddd",
            background: "#fafafa",
          }}
        >
          <button type="button" onClick={onClose} disabled={busy} style={btn}>
            Cancel
          </button>
          <button type="button" onClick={validate} disabled={!text.trim() || busy} style={btn}>
            Validate
          </button>
          <button
            type="button"
            onClick={apply}
            disabled={!result?.ok || !result.hasChanges || busy}
            style={btn}
            title={result?.ok ? (result.hasChanges ? "Apply to this report" : "Nothing to apply") : "Validate first"}
          >
            {busy ? "Applying…" : "Apply"}
          </button>
        </div>
      </div>
    </div>
  );
}