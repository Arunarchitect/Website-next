"use client";

import { memo, useMemo, useRef } from "react";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Icon } from "../ui";
import type { Section } from "./ReportJsonTool";

export type ViewMode = "write" | "split" | "preview";

const EXTENSIONS = [markdown(), EditorView.lineWrapping];
const REMARK = [remarkGfm];

const firstImage = (files?: FileList | null) =>
  Array.from(files ?? []).find((f) => f.type.startsWith("image/"));

type Props = {
  section: Section;
  index: number;
  total: number;
  mode: ViewMode;
  collapsed: boolean;
  dirty: boolean;
  active: boolean;
  dark: boolean;
  urlTransform: (url: string) => string;
  onTitle: (id: number, title: string) => void;
  onContent: (id: number, content: string) => void;
  onToggle: (id: number) => void;
  onMove: (id: number, dir: -1 | 1) => void;
  onDelete: (id: number) => void;
  onAi: (id: number) => void;
  onUpload: (id: number, file: File) => void;
  onActive: (id: number) => void;
  onEditor: (id: number, view: EditorView) => void;
};

function SectionCard(p: Props) {
  const { section: s } = p;
  const fileRef = useRef<HTMLInputElement>(null);

  const words = useMemo(() => {
    const t = s.content.trim();
    return t ? t.split(/\s+/).length : 0;
  }, [s.content]);

  const preview = useMemo(
    () => (
      <ReactMarkdown remarkPlugins={REMARK} urlTransform={p.urlTransform}>
        {s.content}
      </ReactMarkdown>
    ),
    [s.content, p.urlTransform]
  );

  return (
    <section
      id={`sec-${s.id}`}
      className={`rp-card${p.active ? " is-active" : ""}`}
      onFocusCapture={() => p.onActive(s.id)}
    >
      <div className="rp-card-head">
        <button
          className="rp-icon-btn"
          onClick={() => p.onToggle(s.id)}
          aria-expanded={!p.collapsed}
          aria-label={p.collapsed ? "Expand section" : "Collapse section"}
        >
          <Icon name={p.collapsed ? "chevron-right" : "chevron-down"} />
        </button>
        <input
          className="rp-card-title"
          value={s.title}
          maxLength={200}
          placeholder="Section title"
          aria-label="Section title"
          onChange={(e) => p.onTitle(s.id, e.target.value)}
        />
        <span className="rp-card-meta">
          {p.dirty && <span className="rp-dot" title="Saving soon" />}
          {words} words
        </span>
        <div className="rp-card-actions">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) p.onUpload(s.id, f);
              e.target.value = "";
            }}
          />
          <button
            className="rp-icon-btn"
            title="Upload an image into this section"
            aria-label="Upload image"
            onClick={() => fileRef.current?.click()}
          >
            <Icon name="image" />
          </button>
          <button
            className="rp-icon-btn"
            title="Edit this section with AI"
            aria-label="Edit this section with AI"
            onClick={() => p.onAi(s.id)}
          >
            <Icon name="sparkles" />
          </button>
          <button
            className="rp-icon-btn"
            title="Move up"
            aria-label="Move section up"
            disabled={p.index === 0}
            onClick={() => p.onMove(s.id, -1)}
          >
            <Icon name="arrow-up" />
          </button>
          <button
            className="rp-icon-btn"
            title="Move down"
            aria-label="Move section down"
            disabled={p.index === p.total - 1}
            onClick={() => p.onMove(s.id, 1)}
          >
            <Icon name="arrow-down" />
          </button>
          <button
            className="rp-icon-btn rp-del"
            title="Delete section"
            aria-label="Delete section"
            onClick={() => p.onDelete(s.id)}
          >
            <Icon name="trash" />
          </button>
        </div>
      </div>

      {!p.collapsed && (
        <div className={`rp-panes rp-panes-${p.mode}`}>
          {p.mode !== "preview" && (
            <div
              className="rp-pane-edit"
              // capture phase so CodeMirror never inserts a dropped / pasted image file as text
              onPasteCapture={(e) => {
                const f = firstImage(e.clipboardData.files);
                if (f) {
                  e.preventDefault();
                  e.stopPropagation();
                  p.onUpload(s.id, f);
                }
              }}
              onDragOverCapture={(e) => {
                if (Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault();
              }}
              onDropCapture={(e) => {
                const f = firstImage(e.dataTransfer.files);
                if (f) {
                  e.preventDefault();
                  e.stopPropagation();
                  p.onUpload(s.id, f);
                }
              }}
            >
              <CodeMirror
                value={s.content}
                theme={p.dark ? "dark" : "light"}
                extensions={EXTENSIONS}
                minHeight="200px"
                maxHeight="600px"
                placeholder="Write in Markdown. Start with a ## heading. Paste or drop an image to upload it."
                basicSetup={{
                  lineNumbers: false,
                  foldGutter: false,
                  highlightActiveLine: false,
                  highlightActiveLineGutter: false,
                }}
                onChange={(v) => p.onContent(s.id, v)}
                onCreateEditor={(view) => p.onEditor(s.id, view)}
              />
            </div>
          )}
          {p.mode !== "write" && (
            <div className="rp-pane-preview">
              <div className="rp-doc">{preview}</div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default memo(SectionCard);