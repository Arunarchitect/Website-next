"use client";

import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../ui";
import type { TextAlign } from "../api";
import type { EditorCommand, EditorState } from "./editorTypes";
import { TEXT_COLORS, type TextColor } from "./textColor";

const ALIGN: { value: TextAlign; label: string }[] = [
  { value: "left", label: "Align left (whole report)" },
  { value: "both", label: "Align both sides (whole report)" },
  { value: "right", label: "Align right (whole report)" },
];

function ColorPicker({
  color,
  disabled,
  onPick,
}: {
  color: TextColor | null;
  disabled: boolean;
  onPick: (color: TextColor | "") => void;
}) {
  // fixed position: on small screens the toolbar scrolls sideways and would cut the list off
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  return (
    // mousedown is stopped everywhere here so the text stays selected
    <div ref={ref} onMouseDown={(e) => e.preventDefault()}>
      <button
        type="button"
        className="rp-tool rp-color-btn"
        title="Text colour"
        aria-label="Text colour"
        aria-haspopup="menu"
        aria-expanded={!!at}
        disabled={disabled}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 178)) });
        }}
      >
        <span className={color ? `rp-c-${color}` : undefined}>A</span>
      </button>
      {at && (
        <div className="rp-color-pop" role="menu" aria-label="Text colour" style={at}>
          {(["", ...TEXT_COLORS] as const).map((c) => (
            <button
              key={c || "normal"}
              type="button"
              className="rp-menu-item"
              role="menuitemradio"
              aria-checked={(color ?? "") === c}
              onClick={() => {
                setAt(null);
                onPick(c);
              }}
            >
              <span className={`rp-swatch${c ? ` rp-c-${c}` : ""}`} aria-hidden="true" />
              {c ? c[0].toUpperCase() + c.slice(1) : "Normal"}
              {(color ?? "") === c && <Icon name="check" size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function EditorToolbar({
  state,
  disabled,
  onCommand,
  onPicture,
  align,
  onAlign,
}: {
  state: EditorState | null;
  disabled: boolean;
  onCommand: (command: EditorCommand, arg?: string) => void;
  onPicture: (file: File) => void;
  align?: TextAlign;
  onAlign: (align: TextAlign) => void;
}) {
  const file = useRef<HTMLInputElement>(null);

  const button = (command: EditorCommand, icon: IconName, label: string, on = false) => (
    <button
      type="button"
      className="rp-tool"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keep the selection in the text
      onClick={() => onCommand(command)}
    >
      <Icon name={icon} size={18} />
    </button>
  );

  const style = !state?.heading ? "text" : state.heading <= 2 ? "heading" : "subheading";

  return (
    <div className="rp-tools" role="toolbar" aria-label="Formatting">
      <select
        className="rp-control"
        aria-label="Text style"
        value={style}
        disabled={disabled}
        onChange={(e) => onCommand(e.target.value as EditorCommand)}
      >
        <option value="text">Normal text</option>
        <option value="heading">Heading</option>
        <option value="subheading">Subheading</option>
      </select>
      <span className="rp-tool-sep" />
      {button("bold", "bold", "Bold (Ctrl+B)", state?.bold)}
      {button("italic", "italic", "Italic (Ctrl+I)", state?.italic)}
      <ColorPicker color={state?.color ?? null} disabled={disabled} onPick={(c) => onCommand("color", c)} />
      {button("link", "link", "Link")}
      <span className="rp-tool-sep" />
      {button("bullets", "bullets", "Bulleted list", state?.list === "bullet")}
      {button("numbers", "numbers", "Numbered list", state?.list === "ordered")}
      <span className="rp-tool-sep" />
      {/* one setting for the report, so it works without a cursor in the text */}
      {ALIGN.map((a) => (
        <button
          key={a.value}
          type="button"
          className="rp-tool"
          title={a.label}
          aria-label={a.label}
          aria-pressed={align === a.value}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onAlign(a.value)}
        >
          <Icon name={`align-${a.value}`} size={18} />
        </button>
      ))}
      <span className="rp-tool-sep" />
      <button
        type="button"
        className="rp-tool rp-tool-wide"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onCommand("table")}
      >
        <Icon name="table" size={18} /> Table
      </button>
      <button
        type="button"
        className="rp-tool rp-tool-wide"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => file.current?.click()}
      >
        <Icon name="image" size={18} /> Picture
      </button>
      <span className="rp-tool-sep" />
      {button("undo", "undo", "Undo (Ctrl+Z)")}
      {button("redo", "redo", "Redo (Ctrl+Y)")}
      {disabled && <span className="rp-tools-hint">Click in the text to start editing</span>}
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPicture(f);
        }}
      />
    </div>
  );
}
