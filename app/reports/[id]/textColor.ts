/* Coloured text. It is stored in the Markdown as [some text]{.red}, which Quarto
 * understands (reports/models.py turns the name into a colour for the exports).
 * The names here and in TEXT_COLORS on the server must be the same.
 */

export const TEXT_COLORS = ["red", "orange", "green", "blue", "purple", "grey"] as const;
export type TextColor = (typeof TEXT_COLORS)[number];

const NAMES = TEXT_COLORS.join("|");
const CLOSE = new RegExp(`\\]\\{\\.(${NAMES})\\}`);

/** Markdown text without the colour marks, for headings shown as plain text. */
export const withoutColor = (md: string) => md.replace(new RegExp(`\\[([^\\]]*)\\]\\{\\.(?:${NAMES})\\}`, "g"), "$1");

type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
  [key: string]: unknown;
};

const text = (value: string): MdNode[] => (value ? [{ type: "text", value }] : []);

/** Where the "[" that belongs to a "]" at the end of `before` is: [child index, offset]. */
function findOpen(before: MdNode[]): [number, number] | null {
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const value = before[i].type === "text" ? (before[i].value ?? "") : "";
    for (let j = value.length - 1; j >= 0; j--) {
      if (value[j] === "]") depth++;
      else if (value[j] === "[" && depth-- === 0) return [i, j];
    }
  }
  return null;
}

function colorize(children: MdNode[]): MdNode[] {
  const done: MdNode[] = [];
  const todo = [...children];
  while (todo.length) {
    const node = todo.shift()!;
    const hit = node.type === "text" ? CLOSE.exec(node.value ?? "") : null;
    if (!hit) {
      done.push(node.children ? { ...node, children: colorize(node.children) } : node);
      continue;
    }
    const before = [...done, ...text(node.value!.slice(0, hit.index))];
    const open = findOpen(before);
    const rest = node.value!.slice(hit.index + hit[0].length);
    if (!open) {
      done.push(...text(node.value!.slice(0, hit.index + hit[0].length)));
    } else {
      const [i, j] = open;
      const first = before[i].value!;
      done.splice(0, done.length, ...before.slice(0, i), ...text(first.slice(0, j)), {
        type: "textColor",
        color: hit[1],
        data: { hName: "span", hProperties: { className: [`rp-c-${hit[1]}`] } },
        children: [...text(first.slice(j + 1)), ...before.slice(i + 1)],
      });
    }
    todo.unshift(...text(rest));
  }
  return done;
}

/** remark plugin: [text]{.red} becomes a coloured span. Used by the reader and the editor. */
export function remarkTextColor() {
  return (tree: unknown) => {
    const root = tree as MdNode;
    if (root.children) root.children = colorize(root.children);
  };
}
