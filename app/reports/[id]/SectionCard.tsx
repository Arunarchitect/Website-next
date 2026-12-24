"use client";

import { memo, useMemo } from "react";
import dynamic from "next/dynamic";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Icon, Menu } from "../ui";
import { needsMarkdown, type EditMode, type EditorHandle, type EditorState } from "./editorTypes";
import type { Section } from "./ReportJsonTool";
import { remarkTextColor } from "./textColor";

const VisualEditor = dynamic(() => import("./VisualEditor"), {
  ssr: false,
  loading: () => <div className="rp-visual-wait" />,
});

const EXTENSIONS = [markdown(), EditorView.lineWrapping];
const REMARK = [remarkGfm, remarkTextColor];

const firstImage = (files?: FileList | null) =>
  Array.from(files ?? []).find((f) => f.type.startsWith("image/"));

const codeHandle = (view: EditorView): EditorHandle => ({
  isConnected: () => view.dom.isConnected,
  focus: () => view.focus(),
  insert: (text) => {
    const { from, to } = view.state.selection.main;
    const lineStart = view.state.doc.lineAt(from).from;
    const insert = `${from === lineStart ? "" : "\n"}${text}\n`;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length } });
    view.focus();
  },
});

type Props = {
  section: Section;
  index: number;
  total: number;
  mode: EditMode;
  collapsed: boolean;
  dirty: boolean;
  active: boolean;
  dark: boolean;
  urlTransform: (url: string) => string;
  onContent: (id: number, content: string) => void;
  onToggle: (id: number) => void;
  onMove: (id: number, dir: -1 | 1) => void;
  onDelete: (id: number) => void;
  onAi: (id: number) => void;
  onUpload: (id: number, file: File) => void;
  onActive: (id: number) => void;
  onEditor: (id: number, handle: EditorHandle) => void;
  onState: (id: number, state: EditorState) => void;
};

function SectionCard(p: Props) {
  const { section: s } = p;
  const advanced = needsMarkdown(s.content);
  const visual = p.mode === "visual" && !advanced;

  const preview = useMemo(
    () =>
      visual ? null : (
        <ReactMarkdown remarkPlugins={REMARK} urlTransform={p.urlTransform}>
          {s.content}
        </ReactMarkdown>
      ),
    [visual, s.content, p.urlTransform]
  );

  return (
    <section
      id={`sec-${s.id}`}
      className={`rp-card${p.active ? " is-active" : ""}`}
      onFocusCapture={() => p.onActive(s.id)}
    >
      <div className="rp-card-head">
        <button
          className="rp-card-toggle"
          onClick={() => p.onToggle(s.id)}
          aria-expanded={!p.collapsed}
          title={p.collapsed ? "Show this section" : "Hide this section"}
        >
          <Icon name={p.collapsed ? "chevron-right" : "chevron-down"} />
          <span>{s.title || "Untitled"}</span>
        </button>
        {p.dirty && <span className="rp-dot" title="Saving soon" />}
        <Menu label="Section options" icon="more" compact>
          <button className="rp-menu-item" role="menuitem" onClick={() => p.onAi(s.id)}>
            <Icon name="sparkles" /> Edit with AI
          </button>
          <button
            className="rp-menu-item"
            role="menuitem"
            disabled={p.index === 0}
            onClick={() => p.onMove(s.id, -1)}
          >
            <Icon name="arrow-up" /> Move up
          </button>
          <button
            className="rp-menu-item"
            role="menuitem"
            disabled={p.index === p.total - 1}
            onClick={() => p.onMove(s.id, 1)}
          >
            <Icon name="arrow-down" /> Move down
          </button>
          <button className="rp-menu-item rp-menu-danger" role="menuitem" onClick={() => p.onDelete(s.id)}>
            <Icon name="trash" /> Delete section
          </button>
        </Menu>
      </div>

      {!p.collapsed && (
        <div
          // capture phase so the editors never insert a dropped / pasted image file themselves
          onPasteCapture={(e) => {
            const f = firstImage(e.clipboardData.files);
            if (f && !e.clipboardData.types.includes("text/html")) {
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
          {visual ? (
            <VisualEditor
              value={s.content}
              resolveUrl={p.urlTransform}
              onChange={(v) => p.onContent(s.id, v)}
              onReady={(h) => p.onEditor(s.id, h)}
              onState={(st) => p.onState(s.id, st)}
            />
          ) : (
            <>
              {advanced && p.mode === "visual" && (
                <p className="rp-hint rp-advanced">
                  This section uses special export formatting, so it opens as Markdown to keep that safe.
                </p>
              )}
              <div className="rp-panes rp-panes-split">
                <div className="rp-pane-edit">
                  <CodeMirror
                    value={s.content}
                    theme={p.dark ? "dark" : "light"}
                    extensions={EXTENSIONS}
                    minHeight="200px"
                    maxHeight="600px"
                    placeholder="Write in Markdown. Start with a ## heading."
                    basicSetup={{
                      lineNumbers: false,
                      foldGutter: false,
                      highlightActiveLine: false,
                      highlightActiveLineGutter: false,
                    }}
                    onChange={(v) => p.onContent(s.id, v)}
                    onCreateEditor={(view) => p.onEditor(s.id, codeHandle(view))}
                  />
                </div>
                <div className="rp-pane-preview">
                  <div className="rp-doc">{preview}</div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export default memo(SectionCard);
