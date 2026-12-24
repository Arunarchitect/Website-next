/* Section text is Quarto Markdown. The reader page renders plain Markdown, so
 * Quarto-only syntax is translated or dropped here; otherwise clients would see
 * raw ":::" fences and "{#fig-x}" attributes. The stored text is not changed.
 */

import { TEXT_COLORS, withoutColor } from "./textColor";

// {#sec-x} or {.unnumbered} after a heading, {#fig-x width=..} after a picture; not a text colour
const ATTRS = new RegExp(`(^#{1,6}\\s.*?|\\]\\([^)]*\\))\\s*\\{(?!\\.(?:${TEXT_COLORS.join("|")})\\})[#.][^}]*\\}`, "g");

const CALLOUT = /^\s*:{3,}\s*\{[^}]*\.callout-(note|tip|warning|caution|important)\b([^}]*)\}\s*$/;
const DIV = /^\s*:{3,}(\s*(\{[^}]*\}|[\w-]+))?\s*$/;
const FENCE = /^\s*(`{3,}|~{3,})/;

export function readerMarkdown(src: string): string {
  const out: string[] = [];
  const divs: boolean[] = []; // open ::: blocks, true = callout
  let fence = "";

  for (const line of src.split(/\r?\n/)) {
    const quote = divs.includes(true) ? "> " : "";
    const f = line.match(FENCE)?.[1];

    if (fence) {
      if (f && f[0] === fence[0] && f.length >= fence.length) fence = "";
      out.push(quote + line);
      continue;
    }
    if (f) {
      fence = f;
      out.push(quote + line);
      continue;
    }

    const callout = line.match(CALLOUT);
    if (callout) {
      const title =
        callout[2].match(/title="([^"]*)"/)?.[1] || callout[1][0].toUpperCase() + callout[1].slice(1);
      divs.push(true);
      out.push("", `> **${title}**`, ">");
      continue;
    }
    if (DIV.test(line)) {
      if (/^\s*:+\s*$/.test(line)) divs.pop();
      else divs.push(false);
      out.push("");
      continue;
    }

    out.push(
      quote +
        line
          .replace(/\{\{<.*?>\}\}/g, "") // {{< pagebreak >}}
          .replace(ATTRS, "$1"),
    );
  }
  return out.join("\n");
}

/** First heading of a section as plain text, for the contents list. */
export function headingText(md: string): string {
  const h = md.match(/^#{1,6}\s+(.+)$/m)?.[1] ?? "";
  return withoutColor(h)
    .replace(/\{[#.][^}]*\}\s*$/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]|\s#+\s*$/g, "")
    .trim();
}
