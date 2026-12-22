export type EditorCommand =
  | "text"
  | "heading"
  | "subheading"
  | "bold"
  | "italic"
  | "bullets"
  | "numbers"
  | "table"
  | "link"
  | "undo"
  | "redo";

/** What the page can do with a section's editor, whichever editor is showing. */
export type EditorHandle = {
  run?: (command: EditorCommand, arg?: string) => void; // visual editor only
  sync?: () => void; // hand over keystrokes that haven't been reported yet
  insert: (markdown: string) => void;
  focus: () => void;
  isConnected: () => boolean;
};

export type EditorState = {
  heading: number; // 0 = normal text
  bold: boolean;
  italic: boolean;
  list: "bullet" | "ordered" | null;
  hasSelection: boolean;
};

export type EditMode = "visual" | "markdown";

/** Quarto-only syntax the visual editor would damage; such sections open as Markdown. */
export const needsMarkdown = (text: string) =>
  /^\s*:{3,}|\{\{<|\{=\w+\}|\]\([^)\n]*\)\{[^}\n]*\}|^#{1,6}\s.*\{[#.][^}\n]*\}\s*$|\$\$/m.test(text);
