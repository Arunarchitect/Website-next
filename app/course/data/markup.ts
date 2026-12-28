import type { ContentBlock, InlineRun, Reference } from "../types";

/**
 * Small text format used to write lessons, one block per line:
 *
 *   ## Heading            ### Sub-heading
 *   - bullet              1. numbered step
 *   > note Title | text   (also "> tip" and "> warning"; the title is optional)
 *   ![alt text](src "caption")
 *   ---                   divider
 *   anything else         paragraph
 *
 * Inside a line: **bold**  *italic*  ==highlight==  {code}  [text](https://url)  {{ref:id}}
 */

const INLINE =
  /\{\{ref:([\w-]+)\}\}|\{([^{}]+)\}|\*\*([^*]+)\*\*|\*([^*]+)\*|==([^=]+)==|\[([^\]]+)\]\((https?:[^)\s]+)\)/g;

export function parseInline(src: string): InlineRun[] {
  const runs: InlineRun[] = [];
  let last = 0;
  for (const m of src.matchAll(INLINE)) {
    if (m.index > last) runs.push({ type: "text", text: src.slice(last, m.index) });
    if (m[1]) runs.push({ type: "ref", refId: m[1] });
    else if (m[2]) runs.push({ type: "code", text: m[2] });
    else if (m[3]) {
      // {code} inside **bold** stays code, the rest becomes bold
      parseInline(m[3]).forEach((r) => runs.push(r.type === "text" ? { type: "bold", text: r.text } : r));
    }
    else if (m[4]) runs.push({ type: "italic", text: m[4] });
    else if (m[5]) runs.push({ type: "highlight", text: m[5] });
    else runs.push({ type: "link", text: m[6], href: m[7] });
    last = m.index + m[0].length;
  }
  if (last < src.length) runs.push({ type: "text", text: src.slice(last) });
  return runs;
}

export function slugifyHeading(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function parseBlocks(src: string): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  let listOpen = false; // a blank line ends a list

  for (const raw of src.split("\n")) {
    const line = raw.trim();
    if (!line) {
      listOpen = false;
      continue;
    }

    const item = line.match(/^(-|\d+\.)\s+(.*)$/);
    if (item) {
      const ordered = item[1] !== "-";
      const prev = blocks[blocks.length - 1];
      if (listOpen && prev?.type === "list" && !!prev.ordered === ordered) {
        prev.items.push(parseInline(item[2]));
      } else {
        blocks.push({ type: "list", ordered, items: [parseInline(item[2])] });
      }
      listOpen = true;
      continue;
    }
    listOpen = false;

    const heading = line.match(/^(##|###)\s+(.*)$/);
    const callout = line.match(/^>\s*(note|tip|warning)\s+(?:([^|]+?)\s*\|\s*)?(.*)$/);
    const image = line.match(/^!\[([^\]]*)\]\((\S+)(?:\s+"([^"]*)")?\)$/);

    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1] === "##" ? 2 : 3,
        text: heading[2],
        id: slugifyHeading(heading[2]),
      });
    } else if (callout) {
      blocks.push({
        type: "callout",
        variant: callout[1] as "note" | "tip" | "warning",
        ...(callout[2] ? { title: callout[2] } : {}),
        runs: parseInline(callout[3]),
      });
    } else if (image) {
      blocks.push({ type: "image", alt: image[1], src: image[2], ...(image[3] ? { caption: image[3] } : {}) });
    } else if (line === "---") {
      blocks.push({ type: "divider" });
    } else {
      blocks.push({ type: "paragraph", runs: parseInline(line) });
    }
  }
  return blocks;
}

/** The references a text cites, in the order they first appear, so [1], [2]… read in sequence. */
export function collectRefs(blocks: ContentBlock[], library: Record<string, Omit<Reference, "id">>): Reference[] {
  const ids: string[] = [];
  const scan = (runs: InlineRun[]) =>
    runs.forEach((r) => {
      if (r.type === "ref" && !ids.includes(r.refId)) ids.push(r.refId);
    });
  blocks.forEach((b) => {
    if (b.type === "paragraph" || b.type === "callout") scan(b.runs);
    if (b.type === "list") b.items.forEach(scan);
  });
  return ids.map((id) => {
    if (!library[id]) throw new Error(`Unknown reference "${id}": add it to the course references file.`);
    return { id, ...library[id] };
  });
}
