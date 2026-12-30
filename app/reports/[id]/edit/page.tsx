// FILE: app/reports/[id]/edit/page.tsx   (EDITOR page: outline, autosave, sections)
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { defaultUrlTransform } from "react-markdown";
import {
  apiFetch as api,
  downloadReport,
  type ExportFormat,
  type Report,
  type TextAlign,
} from "../../api";
import {
  Icon,
  Menu,
  Modal,
  Spinner,
  ToastProvider,
  useDark,
  useToast,
} from "../../ui";
import type { ReportImage, Section } from "../ReportJsonTool";
import SectionCard from "../SectionCard";
import EditorToolbar from "../EditorToolbar";
import type {
  EditMode,
  EditorCommand,
  EditorHandle,
  EditorState,
} from "../editorTypes";
import AiAssistant from "../AiAssistant";
import { withoutColor } from "../textColor";
import "../../reports.css";

type SaveState = "idle" | "saving" | "error";
const AUTOSAVE_MS = 1200;

const MODE_KEY = "rp-edit-mode";

const headingOf = (c: string) => withoutColor(c.match(/^#{1,6}\s+(.+)$/m)?.[1] ?? "").trim() || undefined;

export default function ReportEditPage() {
  return (
    <div className="rp">
      <ToastProvider>
        <ReportEditor />
      </ToastProvider>
    </div>
  );
}

function ReportEditor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const dark = useDark();

  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sections, setSections] = useState<Section[]>([]);
  const [images, setImages] = useState<ReportImage[]>([]);
  const [dirty, setDirty] = useState<Set<number>>(new Set());
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [mode, setMode] = useState<EditMode>("visual");
  const [tools, setTools] = useState<EditorState | null>(null);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [activeId, setActiveId] = useState<number | null>(null);
  const [ai, setAi] = useState<{ scope: number | null } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Section | null>(null);
  const [imgToDelete, setImgToDelete] = useState<ReportImage | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [deliverables, setDeliverables] = useState<{ id: number; name: string; stage: string }[]>([]);

  // latest values for async code (autosave, handlers) without re-creating callbacks
  const sectionsRef = useRef<Section[]>([]);
  sectionsRef.current = sections;
  const activeRef = useRef<number | null>(null);
  activeRef.current = activeId;
  const dirtyRef = useRef<Set<number>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);
  const views = useRef(new Map<number, EditorHandle>());
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceFor = useRef<number | null>(null);

  // ── load ────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    try {
      const res = await api(`/docs/${id}/`);
      if (!res.ok) {
        setLoadError(
          res.status === 404 || res.status === 403
            ? "This report doesn't exist, or you don't have access to it."
            : `Couldn't load the report (${res.status}). Try signing in again.`,
        );
        return;
      }
      const data: Report = await res.json();
      if (data.can_edit === false) {
        router.replace(`/reports/${id}`); // read-only users belong on the reader page
        return;
      }
      setReport(data);
      setSections(
        [...data.sections].sort((a, b) => a.order - b.order || a.id - b.id),
      );
      setImages(data.images);
      dirtyRef.current = new Set();
      setDirty(new Set());
    } catch {
      setLoadError("Couldn't reach the server.");
    }
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  // what this report can be linked to; without it the choice is just not shown
  const project = report?.project;
  useEffect(() => {
    if (!project) return;
    api(`/docs/${id}/deliverables/`)
      .then((res) => (res.ok ? res.json() : []))
      .then(setDeliverables)
      .catch(() => setDeliverables([]));
  }, [id, project]);

  // ── autosave ────────────────────────────────────────────────────────────

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    // the visual editor reports typing with a short delay; collect what is pending
    views.current.forEach((h) => h.isConnected() && h.sync?.());
    if (timer.current) clearTimeout(timer.current);

    const ids = [...dirtyRef.current];
    if (!ids.length) return true;

    const run = (async () => {
      setSaveState("saving");
      let ok = true;
      await Promise.all(
        ids.map(async (sid) => {
          const s = sectionsRef.current.find((x) => x.id === sid);
          if (!s) {
            dirtyRef.current.delete(sid);
            return;
          }
          const sent = { title: s.title, content: s.content, order: s.order };
          try {
            const res = await api(`/sections/${sid}/`, {
              method: "PATCH",
              body: JSON.stringify(sent),
            });
            if (!res.ok) {
              ok = false;
              return;
            }
            // only clear the flag if nothing changed while the request was in flight
            const now = sectionsRef.current.find((x) => x.id === sid);
            if (
              !now ||
              (now.title === sent.title &&
                now.content === sent.content &&
                now.order === sent.order)
            ) {
              dirtyRef.current.delete(sid);
            }
          } catch {
            ok = false;
          }
        }),
      );
      setDirty(new Set(dirtyRef.current));
      setSaveState(ok ? "idle" : "error");
      if (!ok)
        toast(
          "Couldn't save. You may be offline or lack edit rights.",
          "error",
        );
      else if (dirtyRef.current.size)
        timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
      return ok;
    })();

    inflight.current = run;
    const ok = await run;
    inflight.current = null;
    return ok && dirtyRef.current.size === 0;
  }, [toast]);

  const markDirty = useCallback(
    (ids: number[]) => {
      ids.forEach((i) => dirtyRef.current.add(i));
      setDirty(new Set(dirtyRef.current));
      setSaveState((s) => (s === "error" ? "idle" : s));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
    },
    [flush],
  );

  // Ctrl/Cmd+S saves now; warn before leaving with unsaved edits
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        flush().then((ok) => ok && toast("Saved", "success"));
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current.size) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [flush, toast]);

  // in-app links don't trigger beforeunload, so save first and stay here if that fails
  const leaveTo = async (e: React.MouseEvent, href: string) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (await flush()) router.push(href);
  };

  // ── section edits ───────────────────────────────────────────────────────

  const updateSection = useCallback(
    (sid: number, patch: Partial<Section>) => {
      // the ref is updated at once so that a save started now sends the new text
      sectionsRef.current = sectionsRef.current.map((s) =>
        s.id === sid ? { ...s, ...patch } : s,
      );
      setSections(sectionsRef.current);
      markDirty([sid]);
    },
    [markDirty],
  );

  // the section name in the outline is the first heading of its text
  const onContent = useCallback(
    (sid: number, content: string) => {
      const heading = headingOf(content)?.replace(/[*_`\\]/g, "");
      updateSection(
        sid,
        heading ? { content, title: heading.slice(0, 200) } : { content },
      );
    },
    [updateSection],
  );

  // renumber `order` to match the array; only changed sections are re-saved
  const applyOrder = useCallback(
    (next: Section[]) => {
      const before = new Map(sectionsRef.current.map((s) => [s.id, s.order]));
      const reordered = next.map((s, i) => ({ ...s, order: i }));
      setSections(reordered);
      const changed = reordered.filter(
        (s) => (before.has(s.id) ? before.get(s.id) : s.order) !== s.order,
      );
      if (changed.length) markDirty(changed.map((s) => s.id));
    },
    [markDirty],
  );

  const addSection = async (afterId?: number) => {
    const list = sectionsRef.current;
    const idx =
      afterId != null
        ? list.findIndex((s) => s.id === afterId) + 1
        : list.length;
    const res = await api(`/sections/`, {
      method: "POST",
      body: JSON.stringify({
        report: Number(id),
        title: "New section",
        content: "## New section\n\n",
        order: idx,
      }),
    }).catch(() => null);
    if (!res?.ok) return toast("Couldn't add the section.", "error");
    const s: Section = await res.json();
    applyOrder([...list.slice(0, idx), s, ...list.slice(idx)]);
    setActiveId(s.id);
    setTimeout(() => {
      document
        .getElementById(`sec-${s.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      views.current.get(s.id)?.focus();
    }, 60);
  };

  const onMove = useCallback(
    (sid: number, dir: -1 | 1) => {
      const list = [...sectionsRef.current];
      const i = list.findIndex((s) => s.id === sid);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      applyOrder(list);
    },
    [applyOrder],
  );

  const dropOn = (targetId: number) => {
    const from = dragId;
    setDragId(null);
    setOverId(null);
    if (from == null || from === targetId) return;
    const list = [...sectionsRef.current];
    const a = list.findIndex((s) => s.id === from);
    const b = list.findIndex((s) => s.id === targetId);
    if (a < 0 || b < 0) return;
    const [moved] = list.splice(a, 1);
    list.splice(b, 0, moved);
    applyOrder(list);
  };

  const onDelete = useCallback((sid: number) => {
    setToDelete(sectionsRef.current.find((s) => s.id === sid) ?? null);
  }, []);

  const confirmDelete = async () => {
    if (!toDelete) return;
    const sid = toDelete.id;
    const res = await api(`/sections/${sid}/`, { method: "DELETE" }).catch(
      () => null,
    );
    setToDelete(null);
    if (!res?.ok) return toast("Couldn't delete the section.", "error");
    dirtyRef.current.delete(sid);
    views.current.delete(sid);
    setDirty(new Set(dirtyRef.current));
    setSections((prev) => prev.filter((s) => s.id !== sid));
    toast("Section deleted", "success");
  };

  const onToggle = useCallback((sid: number) => {
    setCollapsed((prev) => {
      const n = new Set(prev);
      if (n.has(sid)) n.delete(sid);
      else n.add(sid);
      return n;
    });
  }, []);

  const jumpTo = (sid: number) => {
    setActiveId(sid);
    setCollapsed((prev) => {
      if (!prev.has(sid)) return prev;
      const n = new Set(prev);
      n.delete(sid);
      return n;
    });
    document
      .getElementById(`sec-${sid}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // ── images ──────────────────────────────────────────────────────────────

  const onEditor = useCallback((sid: number, handle: EditorHandle) => {
    views.current.set(sid, handle);
  }, []);

  const onState = useCallback((sid: number, state: EditorState) => {
    if (sid === activeRef.current) setTools(state);
  }, []);

  const onCommand = (command: EditorCommand, arg?: string) => {
    const handle = activeId == null ? undefined : views.current.get(activeId);
    if (!handle?.run || !handle.isConnected()) return;
    if (command !== "link") return handle.run(command, arg);
    if (!tools?.hasSelection)
      return toast("Select the words you want to link first.");
    const href = window.prompt("Link address", "https://")?.trim();
    if (href && href !== "https://") handle.run("link", href);
  };

  const changeMode = (next: EditMode) => {
    views.current.forEach((h) => h.isConnected() && h.sync?.());
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* private window: the choice just isn't remembered */
    }
  };

  useEffect(() => {
    try {
      if (localStorage.getItem(MODE_KEY) === "markdown") setMode("markdown");
    } catch {
      /* ignore */
    }
  }, []);

  // insert at the cursor if the editor is open, otherwise append to the section
  const insertMarkdown = useCallback(
    (sid: number, text: string) => {
      const view = views.current.get(sid);
      if (view?.isConnected()) {
        view.insert(text);
        return;
      }
      const cur = sectionsRef.current.find((s) => s.id === sid);
      if (cur)
        onContent(sid, `${cur.content.replace(/\s*$/, "")}\n\n${text}\n`);
    },
    [onContent],
  );

  const onUpload = useCallback(
    async (sid: number, file: File) => {
      const base = file.name.replace(/\.[^.]+$/, "");
      const caption = /^image$/i.test(base) ? "Pasted image" : base;
      toast("Uploading image…");
      const fd = new FormData();
      fd.append("image", file);
      fd.append("caption", caption);
      const res = await api(`/docs/${id}/upload_image/`, {
        method: "POST",
        body: fd,
      }).catch(() => null);
      if (!res?.ok) {
        const err = res ? await res.json().catch(() => ({})) : {};
        const msg =
          Object.values(err).flat().join(" ") ||
          "check the file type and size (max 10 MB)";
        return toast(`Upload failed: ${msg}`, "error");
      }
      const img: ReportImage = await res.json();
      setImages((prev) => [...prev, img]);
      insertMarkdown(sid, img.markdown);
      toast("Image added", "success");
    },
    [id, insertMarkdown, toast],
  );

  const insertExisting = (img: ReportImage) => {
    const target = sections.length ? (activeId ?? sections[0].id) : null;
    if (target == null) return toast("Add a section first.", "error");
    if (activeId == null)
      return toast("Click in the text where the picture should go first.");
    insertMarkdown(target, img.markdown);
    toast(
      `Inserted into “${sections.find((s) => s.id === target)?.title || "section"}”`,
      "success",
    );
  };

  // rewrite every ![..](img:ID) in all sections; `to` is the replacement ("" removes it)
  const rewriteRefs = (imgId: number, to: string) => {
    const re = new RegExp(`!\\[[^\\]]*\\]\\(img:${imgId}\\)`, "g");
    const changed: number[] = [];
    const next = sectionsRef.current.map((s) => {
      const content = s.content.replace(re, to);
      if (content === s.content) return s;
      changed.push(s.id);
      return { ...s, content };
    });
    if (changed.length) {
      setSections(next);
      markDirty(changed);
    }
  };

  const usesOf = (imgId: number) =>
    sections.filter((s) => s.content.includes(`(img:${imgId})`)).length;

  const renameImage = async (img: ReportImage) => {
    const v = window.prompt("Image caption", img.caption)?.trim();
    if (!v || v === img.caption) return;
    const res = await api(`/docs/${id}/images/${img.id}/`, {
      method: "PATCH",
      body: JSON.stringify({ caption: v }),
    }).catch(() => null);
    if (!res?.ok) return toast("Couldn't rename the image.", "error");
    const upd: ReportImage = await res.json();
    setImages((prev) => prev.map((i) => (i.id === img.id ? upd : i)));
    rewriteRefs(img.id, upd.markdown); // keep alt text in the sections in sync
    toast("Image renamed", "success");
  };

  const replaceImage = async (imgId: number, file: File) => {
    toast("Replacing image…");
    const fd = new FormData();
    fd.append("image", file);
    const res = await api(`/docs/${id}/images/${imgId}/`, {
      method: "PUT",
      body: fd,
    }).catch(() => null);
    if (!res?.ok) {
      const err = res ? await res.json().catch(() => ({})) : {};
      const msg =
        Object.values(err).flat().join(" ") || "check the file type and size";
      return toast(`Replace failed: ${msg}`, "error");
    }
    const upd: ReportImage = await res.json();
    // cache-bust so the browser shows the new picture
    const url = `${upd.url}${upd.url.includes("?") ? "&" : "?"}v=${Date.now()}`;
    setImages((prev) =>
      prev.map((i) => (i.id === imgId ? { ...upd, url } : i)),
    );
    toast("Image replaced", "success");
  };

  const confirmDeleteImage = async () => {
    if (!imgToDelete) return;
    const img = imgToDelete;
    setImgToDelete(null);
    const res = await api(`/docs/${id}/images/${img.id}/`, {
      method: "DELETE",
    }).catch(() => null);
    if (!res?.ok) return toast("Couldn't delete the image.", "error");
    setImages((prev) => prev.filter((i) => i.id !== img.id));
    rewriteRefs(img.id, ""); // remove dangling references so export doesn't break
    toast("Image deleted", "success");
  };

  // map "img:12" -> real URL for the preview
  const imgMap = useMemo(
    () => Object.fromEntries(images.map((i) => [`img:${i.id}`, i.url])),
    [images],
  );
  const urlTransform = useCallback(
    (url: string) => imgMap[url] ?? defaultUrlTransform(url),
    [imgMap],
  );

  // ── report-level actions ────────────────────────────────────────────────

  const exportAs = async (fmt: ExportFormat) => {
    setExporting(fmt.toUpperCase());
    try {
      if (!(await flush()))
        return toast("Fix the save error before exporting.", "error");
      await downloadReport(`/docs/${id}`, report?.title ?? "", fmt);
      toast(`${fmt.toUpperCase()} downloaded`, "success");
    } catch (e) {
      toast(`Export failed: ${e instanceof Error ? e.message : e}`, "error");
    } finally {
      setExporting(null);
    }
  };

  // Opens the rendered report in a new tab instead of downloading it.
  const openPreview = async (fmt: "html" | "pdf") => {
    // open the tab synchronously, in the click, or pop-up blockers stop it
    const w = window.open("", "_blank");
    if (!w) return toast("Allow pop-ups for this site to preview.", "error");
    w.document.write(
      "<p style='font-family:sans-serif;padding:16px'>Rendering…</p>",
    );
    setExporting(fmt.toUpperCase());
    try {
      if (!(await flush())) {
        w.close();
        return toast("Fix the save error before previewing.", "error");
      }
      const res = await api(`/docs/${id}/export/?format=${fmt}&inline=1`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        w.close();
        return toast(`Preview failed: ${err.error ?? res.status}`, "error");
      }
      if (fmt === "pdf") {
        w.location.href = URL.createObjectURL(await res.blob()); // browser's own PDF viewer
      } else {
        const html = await res.text();
        w.document.open();
        w.document.write(
          "<!doctype html><title>Report preview</title>" +
            "<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style>",
        );
        w.document.close();
        // sandboxed without allow-same-origin: report HTML can't read localStorage.access
        const f = w.document.createElement("iframe");
        f.setAttribute("sandbox", "allow-scripts allow-popups");
        f.srcdoc = html;
        w.document.body.appendChild(f);
      }
    } catch {
      w.close();
      toast("Preview failed. Try again.", "error");
    } finally {
      setExporting(null);
    }
  };

  const saveTitle = async (value: string) => {
    setEditingTitle(false);
    const v = value.trim();
    if (!report || !v || v === report.title) return;
    const res = await api(`/docs/${id}/`, {
      method: "PATCH",
      body: JSON.stringify({
        title: v,
        organisation: report.organisation,
        project: report.project,
      }),
    }).catch(() => null);
    if (res?.ok) setReport((r) => (r ? { ...r, title: v } : r));
    else toast("Couldn't rename the report.", "error");
  };

  const saveDeliverable = async (deliverable: number | null) => {
    const before = report?.deliverable ?? null;
    setReport((r) => (r ? { ...r, deliverable } : r)); // show it at once
    const res = await api(`/docs/${id}/`, {
      method: "PATCH",
      body: JSON.stringify({ deliverable }),
    }).catch(() => null);
    if (res?.ok) return toast(deliverable ? "Linked to the deliverable" : "Link removed", "success");
    setReport((r) => (r ? { ...r, deliverable: before } : r));
    toast("Couldn't link the report.", "error");
  };

  const saveAlign = async (text_align: TextAlign) => {
    const before = report?.text_align;
    if (!report || text_align === before) return;
    setReport((r) => (r ? { ...r, text_align } : r)); // show it at once
    const res = await api(`/docs/${id}/`, {
      method: "PATCH",
      body: JSON.stringify({ text_align }),
    }).catch(() => null);
    if (res?.ok) return toast("Alignment changed for the whole report", "success");
    setReport((r) => (r ? { ...r, text_align: before } : r));
    toast("Couldn't change the alignment.", "error");
  };

  // ── render ──────────────────────────────────────────────────────────────

  if (!report) {
    return loadError ? (
      <div className="rp-state">
        <p>{loadError}</p>
        <Link href="/reports" className="rp-btn">
          Back to reports
        </Link>
      </div>
    ) : (
      <div className="rp-state">
        <Spinner /> Loading report…
      </div>
    );
  }

  const pill =
    saveState === "saving" ? (
      <span className="rp-pill">
        <Spinner /> Saving…
      </span>
    ) : saveState === "error" ? (
      <button className="rp-pill rp-pill-error" onClick={() => void flush()}>
        Save failed. Retry
      </button>
    ) : dirty.size > 0 ? (
      <button
        className="rp-pill rp-pill-warn"
        onClick={() => void flush()}
        title="Save now (Ctrl+S)"
      >
        Unsaved changes
      </button>
    ) : (
      <span className="rp-pill rp-pill-ok">
        <Icon name="check" size={14} /> Saved
      </span>
    );

  return (
    <>
      <header className="rp-topbar">
        <div className="rp-topbar-main">
          <Link
            href="/reports"
            className="rp-back"
            onClick={(e) => leaveTo(e, "/reports")}
          >
            <Icon name="arrow-left" /> Reports
          </Link>
          <div className="rp-titleblock">
            {editingTitle ? (
              <input
                className="rp-title-input"
                autoFocus
                defaultValue={report.title}
                maxLength={200}
                aria-label="Report title"
                onBlur={(e) => saveTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setEditingTitle(false);
                }}
              />
            ) : (
              <button
                className="rp-title"
                onClick={() => setEditingTitle(true)}
                title="Rename report"
              >
                {report.title}
              </button>
            )}
            <span className="rp-crumb">
              {report.organisation_name}
              {report.project_name ? ` › ${report.project_name}` : ""}
            </span>
            {deliverables.length > 0 && (
              <label className="rp-crumb rp-deliverable">
                Deliverable
                <select
                  value={report.deliverable ?? ""}
                  onChange={(e) => void saveDeliverable(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Not linked</option>
                  {deliverables.map((d) => (
                    <option key={d.id} value={d.id}>
                      Stage {d.stage} · {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        <div className="rp-topbar-actions">
          {pill}
          <button className="rp-btn" onClick={() => setAi({ scope: null })}>
            <Icon name="sparkles" /> AI assistant
          </button>
          <Menu
            label={exporting ? `Rendering ${exporting}…` : "More"}
                        disabled={!!exporting}
          >
            <button
              className="rp-menu-item"
              role="menuitem"
              onClick={() => exportAs("html")}
            >
              HTML (single file)
            </button>
            <button
              className="rp-menu-item"
              role="menuitem"
              onClick={() => exportAs("pdf")}
            >
              PDF
            </button>
            <button
              className="rp-menu-item"
              role="menuitem"
              onClick={() => exportAs("docx")}
            >
              Word (.docx)
            </button>
            <button
              className="rp-menu-item"
              role="menuitem"
              onClick={() => openPreview("html")}
            >
              Open HTML in new tab
            </button>
            <button
              className="rp-menu-item"
              role="menuitem"
              onClick={() => openPreview("pdf")}
            >
              Open PDF in new tab
            </button>
            <button
              className="rp-menu-item rp-menu-split"
              role="menuitem"
              onClick={() =>
                changeMode(mode === "visual" ? "markdown" : "visual")
              }
            >
              {mode === "visual" ? "Edit as Markdown" : "Back to the visual editor"}
            </button>
          </Menu>
          <Link
            href={`/reports/${id}`}
            className="rp-btn rp-primary"
            onClick={(e) => leaveTo(e, `/reports/${id}`)}
          >
            <Icon name="eye" /> View report
          </Link>
        </div>

        {mode === "visual" ? (
          <EditorToolbar
            state={tools}
            disabled={
              activeId == null || !views.current.get(activeId)?.isConnected()
            }
            onCommand={onCommand}
            onPicture={(f) => activeId != null && onUpload(activeId, f)}
            align={report.text_align}
            onAlign={saveAlign}
          />
        ) : (
          <button
            className="rp-pill rp-pill-warn"
            onClick={() => changeMode("visual")}
          >
            Editing as Markdown. Switch back to the visual editor
          </button>
        )}
      </header>

      <div className="rp-body">
        <aside className="rp-rail" aria-label="Report outline">
          <div className="rp-rail-head">
            Sections
            <button
              className="rp-icon-btn"
              onClick={() => addSection()}
              aria-label="Add section"
              title="Add section"
            >
              <Icon name="plus" />
            </button>
          </div>
          <ol className="rp-outline">
            {sections.map((s) => (
              <li
                key={s.id}
                draggable
                className={`${s.id === activeId ? "is-active" : ""} ${s.id === dragId ? "is-drag" : ""} ${
                  s.id === overId && dragId !== s.id ? "is-over" : ""
                }`}
                onDragStart={(e) => {
                  setDragId(s.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  if (dragId == null) return;
                  e.preventDefault();
                  setOverId(s.id);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  dropOn(s.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOverId(null);
                }}
              >
                <span
                  className="rp-grip"
                  aria-hidden="true"
                  title="Drag to reorder"
                >
                  <Icon name="grip" size={14} />
                </span>
                <button
                  className="rp-outline-btn"
                  onClick={() => jumpTo(s.id)}
                  title={s.title}
                >
                  {s.title || "Untitled"}
                </button>
                {dirty.has(s.id) && (
                  <span className="rp-dot" title="Saving soon" />
                )}
              </li>
            ))}
          </ol>

          <details className="rp-images" open>
            <summary>
              Pictures{images.length ? ` (${images.length})` : ""}
            </summary>
            {images.length === 0 ? (
              <p className="rp-hint" style={{ margin: "8px 8px 0" }}>
                Paste or drop a picture into the text, or use Picture in the toolbar.
              </p>
            ) : (
              <>
                <div className="rp-thumbs">
                  {images.map((img) => (
                    <div className="rp-thumb" key={img.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt="" />
                      <span title={img.caption}>{img.caption}</span>
                      <div className="rp-thumb-actions">
                        <button
                          className="rp-thumb-insert"
                          onClick={() => insertExisting(img)}
                          title="Insert at the cursor"
                        >
                          Insert
                        </button>
                        <button
                          className="rp-icon-btn"
                          onClick={() => renameImage(img)}
                          title="Change caption"
                          aria-label={`Change caption of ${img.caption}`}
                        >
                          <Icon name="pencil" size={14} />
                        </button>
                        <button
                          className="rp-icon-btn"
                          onClick={() => {
                            replaceFor.current = img.id;
                            replaceInput.current?.click();
                          }}
                          title="Replace with another file"
                          aria-label={`Replace ${img.caption}`}
                        >
                          <Icon name="swap" size={14} />
                        </button>
                        <button
                          className="rp-icon-btn rp-del"
                          onClick={() => setImgToDelete(img)}
                          title="Delete"
                          aria-label={`Delete ${img.caption}`}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </details>
        </aside>

        <main data-align={report.text_align}>
          {sections.map((s, i) => (
            <SectionCard
              key={s.id}
              section={s}
              index={i}
              total={sections.length}
              mode={mode}
              collapsed={collapsed.has(s.id)}
              dirty={dirty.has(s.id)}
              active={s.id === activeId}
              dark={dark}
              urlTransform={urlTransform}
              onContent={onContent}
              onToggle={onToggle}
              onMove={onMove}
              onDelete={onDelete}
              onAi={(sid) => setAi({ scope: sid })}
              onUpload={onUpload}
              onActive={setActiveId}
              onEditor={onEditor}
              onState={onState}
            />
          ))}
          <button className="rp-add" onClick={() => addSection()}>
            <Icon name="plus" /> Add section
          </button>
        </main>
      </div>

      {ai && (
        <AiAssistant
          report={report}
          sections={sections}
          images={images}
          api={api}
          initialScope={ai.scope}
          ensureSaved={flush}
          onChanged={load}
          onClose={() => setAi(null)}
        />
      )}

      {toDelete && (
        <Modal
          title="Delete this section?"
          onClose={() => setToDelete(null)}
          footer={
            <>
              <button className="rp-btn" onClick={() => setToDelete(null)}>
                Cancel
              </button>
              <button className="rp-btn rp-danger" onClick={confirmDelete}>
                Delete section
              </button>
            </>
          }
        >
          <div className="rp-modal-body">
            <p style={{ margin: 0 }}>
              “{toDelete.title || "Untitled"}” will be removed from the report.
              Images it uses stay in the image library.
            </p>
          </div>
        </Modal>
      )}

      {/* hidden picker used by the Replace button */}
      <input
        ref={replaceInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && replaceFor.current != null)
            void replaceImage(replaceFor.current, f);
          e.target.value = "";
        }}
      />

      {imgToDelete && (
        <Modal
          title="Delete this image?"
          onClose={() => setImgToDelete(null)}
          footer={
            <>
              <button className="rp-btn" onClick={() => setImgToDelete(null)}>
                Cancel
              </button>
              <button
                className="rp-btn rp-danger"
                onClick={confirmDeleteImage}
              >
                Delete image
              </button>
            </>
          }
        >
          <div className="rp-modal-body">
            <p style={{ margin: 0 }}>
              “{imgToDelete.caption}” will be deleted from the server.
              {usesOf(imgToDelete.id) > 0
                ? ` It is used in ${usesOf(imgToDelete.id)} section(s); those references will be removed.`
                : " It isn't used in any section."}
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}