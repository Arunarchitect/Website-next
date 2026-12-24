"use client";

/* Word-style editor for one section. What is stored stays Markdown, so export,
 * the AI tool and the reader page keep working; the writer never sees it.
 */

import { useEffect, useRef } from "react";
import { CrepeBuilder } from "@milkdown/crepe/builder";
import { linkTooltip } from "@milkdown/crepe/feature/link-tooltip";
import { placeholder } from "@milkdown/crepe/feature/placeholder";
import { table } from "@milkdown/crepe/feature/table";
import { commandsCtx, editorViewCtx, parserCtx, remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import {
  imageSchema,
  toggleBulletListCommand,
  toggleEmphasisCommand,
  toggleLinkCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  wrapInHeadingCommand,
} from "@milkdown/kit/preset/commonmark";
import { insertTableCommand } from "@milkdown/kit/preset/gfm";
import { redoCommand, undoCommand } from "@milkdown/kit/plugin/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { $markSchema, $remark, $view } from "@milkdown/kit/utils";
import "@milkdown/crepe/theme/common/prosemirror.css";
import "@milkdown/crepe/theme/common/reset.css";
import "@milkdown/crepe/theme/common/link-tooltip.css";
import "@milkdown/crepe/theme/common/placeholder.css";
import "@milkdown/crepe/theme/common/table.css";
import type { EditorCommand, EditorHandle, EditorState } from "./editorTypes";
import { TEXT_COLORS, remarkTextColor, type TextColor } from "./textColor";

const colorRemark = $remark("textColor", () => remarkTextColor);
const colorMark = $markSchema("textColor", () => ({
  attrs: { color: { default: "red", validate: "string" } },
  parseDOM: TEXT_COLORS.map((color) => ({ tag: `span.rp-c-${color}`, attrs: { color } })),
  toDOM: (mark) => ["span", { class: `rp-c-${mark.attrs.color}` }, 0],
  parseMarkdown: {
    match: (node) => node.type === "textColor",
    runner: (state, node, type) => {
      state.openMark(type, { color: node.color });
      state.next(node.children);
      state.closeMark(type);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === "textColor",
    runner: (state, mark) => {
      state.withMark(mark, "textColor", undefined, { color: mark.attrs.color });
    },
  },
}));

type MdWriter = {
  enter: (construct: "label") => () => void;
  containerPhrasing: (node: unknown, info: object) => string;
};
const writeColor = (node: { color: string }, _parent: unknown, state: MdWriter, info: object) => {
  const exit = state.enter("label"); // escapes brackets inside the text
  const inner = state.containerPhrasing(node, { ...info, before: "[", after: "]" });
  exit();
  return `[${inner}]{.${node.color}}`;
};

type Props = {
  value: string;
  resolveUrl: (url: string) => string;
  onChange: (markdown: string) => void;
  onReady: (handle: EditorHandle) => void;
  onState: (state: EditorState) => void;
};

// Milkdown writes empty lines and empty table cells as <br />; exports don't want them
const clean = (md: string) =>
  md
    .replace(/^[ \t]*<br\s*\/?>[ \t]*$/gim, "")
    .replace(/\|[ \t]*<br\s*\/?>[ \t]*(?=\|)/gi, "|  ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export default function VisualEditor(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const known = useRef(props.value.trim()); // the text the editor and the page agree on
  const base = useRef(""); // the editor's own rendering of `known`
  const editor = useRef<CrepeBuilder | null>(null);

  useEffect(() => {
    if (!root.current) return;
    let gone = false;
    known.current = latest.current.value.trim();
    const crepe = new CrepeBuilder({
      root: root.current,
      defaultValue: latest.current.value,
      preserveSource: true,
      ariaLabel: "Section text",
    })
      .addFeature(table)
      .addFeature(linkTooltip, { inputPlaceholder: "Paste a link" })
      .addFeature(placeholder, { text: "Start writing…", mode: "doc" });

    // text colour is stored as [text]{.red}
    crepe.editor
      .config((ctx) =>
        ctx.update(remarkStringifyOptionsCtx, (options) => ({
          ...options,
          handlers: {
            ...options.handlers,
            textColor: writeColor,
          } as typeof options.handlers,
        })),
      )
      .use(colorRemark)
      .use(colorMark);

    // pictures are stored as ![caption](img:12); show the real file and its caption
    crepe.editor.use(
      $view(imageSchema.node, () => (node) => {
        const dom = document.createElement("span");
        dom.className = "rp-fig rp-fig-edit";
        dom.contentEditable = "false";
        const img = document.createElement("img");
        const cap = document.createElement("span");
        cap.className = "rp-figcap";
        const draw = (attrs: Record<string, unknown>) => {
          img.dataset.src = String(attrs.src ?? "");
          img.src = latest.current.resolveUrl(img.dataset.src);
          img.alt = String(attrs.alt ?? "");
          cap.textContent = img.alt;
        };
        draw(node.attrs);
        dom.append(img, cap);
        return {
          dom,
          update: (next) => {
            if (next.type !== node.type) return false;
            draw(next.attrs);
            return true;
          },
          ignoreMutation: () => true,
        };
      }),
    );

    const push = () => {
      const raw = crepe.getMarkdown();
      if (raw === base.current) return;
      base.current = raw;
      const md = clean(raw);
      if (md === known.current) return;
      known.current = md;
      latest.current.onChange(md);
    };

    const readState = () =>
      crepe.editor.action((ctx) => {
        const { state } = ctx.get(editorViewCtx);
        const { $from, from, to, empty } = state.selection;
        const has = (mark: string) => {
          const type = state.schema.marks[mark];
          if (!type) return false;
          return empty
            ? !!type.isInSet(state.storedMarks ?? $from.marks())
            : state.doc.rangeHasMark(from, to, type);
        };
        const colorAt = () => {
          const type = state.schema.marks.textColor;
          const marks = empty
            ? (state.storedMarks ?? $from.marks())
            : (state.doc.resolve(from + 1 <= to ? from + 1 : to).marks());
          return (type?.isInSet(marks)?.attrs.color as TextColor | undefined) ?? null;
        };
        let list: EditorState["list"] = null;
        for (let d = $from.depth; d > 0; d--) {
          const name = $from.node(d).type.name;
          if (name === "bullet_list" || name === "ordered_list") {
            list = name === "bullet_list" ? "bullet" : "ordered";
            break;
          }
        }
        latest.current.onState({
          heading: $from.parent.type.name === "heading" ? Number($from.parent.attrs.level) : 0,
          bold: has("strong"),
          italic: has("emphasis"),
          color: colorAt(),
          list,
          hasSelection: !empty,
        });
      });

    // Milkdown announces a selection before it is applied, so read it a moment later
    let reading: ReturnType<typeof setTimeout> | undefined;
    const report = () => {
      clearTimeout(reading);
      reading = setTimeout(() => editor.current === crepe && readState());
    };

    crepe.on((api) => {
      api.markdownUpdated(push);
      api.selectionUpdated(report);
      api.focus(report);
    });

    const run = (command: EditorCommand, arg?: string) =>
      crepe.editor.action((ctx) => {
        const commands = ctx.get(commandsCtx);
        switch (command) {
          case "text":
            commands.call(turnIntoTextCommand.key);
            break;
          case "heading":
            commands.call(wrapInHeadingCommand.key, 2);
            break;
          case "subheading":
            commands.call(wrapInHeadingCommand.key, 3);
            break;
          case "bold":
            commands.call(toggleStrongCommand.key);
            break;
          case "italic":
            commands.call(toggleEmphasisCommand.key);
            break;
          case "bullets":
            commands.call(toggleBulletListCommand.key);
            break;
          case "numbers":
            commands.call(toggleOrderedListCommand.key);
            break;
          case "table":
            commands.call(insertTableCommand.key, { row: 3, col: 3 });
            break;
          case "link":
            commands.call(toggleLinkCommand.key, { href: arg ?? "" });
            break;
          case "color": {
            // arg = colour name, "" = back to the normal colour
            const view = ctx.get(editorViewCtx);
            const { tr, schema, selection } = view.state;
            const type = schema.marks.textColor;
            if (selection.empty) {
              tr.removeStoredMark(type); // nothing selected: colour what is typed next
              if (arg) tr.addStoredMark(type.create({ color: arg }));
            } else {
              tr.removeMark(selection.from, selection.to, type);
              if (arg) tr.addMark(selection.from, selection.to, type.create({ color: arg }));
            }
            view.dispatch(tr);
            break;
          }
          case "undo":
            commands.call(undoCommand.key);
            break;
          case "redo":
            commands.call(redoCommand.key);
            break;
        }
        ctx.get(editorViewCtx).focus();
        report();
      });

    // pictures go on a line of their own, never inside a heading, list or table
    const insertBelow = (md: string) =>
      crepe.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { state } = view;
        const { $from } = state.selection;
        const content = ctx.get(parserCtx)(md).content;
        const inBlock = $from.depth > 0;
        const block = inBlock ? $from.node(1) : null;
        const blank = block?.type.name === "paragraph" && block.content.size === 0;
        const start = inBlock ? (blank ? $from.before(1) : $from.after(1)) : state.selection.to;
        const tr = state.tr.replaceWith(start, blank ? $from.after(1) : start, content);
        const end = start + content.size;
        if (end === tr.doc.content.size) {
          tr.insert(end, state.schema.nodes.paragraph.create()); // room to keep typing
        }
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(end + 1, tr.doc.content.size))));
        view.dispatch(tr.scrollIntoView());
        view.focus();
      });

    const created = crepe.create().then(() => {
      if (gone) return;
      editor.current = crepe;
      base.current = crepe.getMarkdown();
      latest.current.onReady({
        run,
        sync: push,
        insert: insertBelow,
        focus: () => crepe.editor.action((ctx) => ctx.get(editorViewCtx).focus()),
        isConnected: () => editor.current === crepe,
      });
    });

    return () => {
      gone = true;
      if (editor.current === crepe) {
        push(); // keep the last keystrokes when switching to Markdown or collapsing
        editor.current = null;
      }
      void created.then(() => crepe.destroy());
    };
  }, []);

  // text changed from outside (AI reply applied, picture renamed or deleted)
  useEffect(() => {
    const crepe = editor.current;
    if (!crepe || props.value.trim() === known.current) return;
    known.current = props.value.trim();
    crepe.setMarkdown(props.value);
    base.current = crepe.getMarkdown();
  }, [props.value]);

  // picture list changed (uploaded, replaced): refresh the addresses
  useEffect(() => {
    root.current?.querySelectorAll<HTMLImageElement>("img[data-src]").forEach((img) => {
      img.src = props.resolveUrl(img.dataset.src ?? "");
    });
  }, [props.resolveUrl]);

  return <div ref={root} className="rp-visual rp-doc" />;
}
