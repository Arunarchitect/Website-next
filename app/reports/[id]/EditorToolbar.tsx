"use client";

import { useRef } from "react";
import { Icon, type IconName } from "../ui";
import type { EditorCommand, EditorState } from "./editorTypes";

export default function EditorToolbar({
  state,
  disabled,
  onCommand,
  onPicture,
}: {
  state: EditorState | null;
  disabled: boolean;
  onCommand: (command: EditorCommand) => void;
  onPicture: (file: File) => void;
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
      {button("link", "link", "Link")}
      <span className="rp-tool-sep" />
      {button("bullets", "bullets", "Bulleted list", state?.list === "bullet")}
      {button("numbers", "numbers", "Numbered list", state?.list === "ordered")}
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
