// Plain-text and PDF (clickable links) output for a group of guest links. No dependencies.
export type ShareItem = { name: string; project: string; url: string };

export function shareText(message: string, items: ShareItem[]) {
  return [message.trim(), ...items.map((i) => `${i.name} (${i.project})\n${i.url}`)].filter(Boolean).join("\n\n");
}

export function saveBlob(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Helvetica advance widths for ASCII 32..126, per 1000 units.
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const PW = 595.28; // A4, points
const PH = 841.89;
const M = 50;
const MAXW = PW - 2 * M;

const clean = (t: string) =>
  [...t].map((c) => (c.charCodeAt(0) < 32 ? " " : c.charCodeAt(0) > 255 ? "?" : c)).join("");
const esc = (t: string) => clean(t).replace(/[\\()]/g, "\\$&");
const textW = (t: string, size: number, bold = false) =>
  ([...clean(t)].reduce((a, c) => {
    const k = c.charCodeAt(0);
    return a + (k >= 32 && k <= 126 ? HELV[k - 32] : 556);
  }, 0) /
    1000) *
  size *
  (bold ? 1.06 : 1);

// Greedy word wrap; words longer than the line (URLs) are split by character.
function wrap(text: string, size: number, width: number, bold = false): string[] {
  const fits = (s: string) => textW(s, size, bold) <= width;
  const out: string[] = [];
  let line = "";
  for (const word of clean(text).split(/\s+/).filter(Boolean)) {
    let w = word;
    const joined = line ? `${line} ${w}` : w;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line) {
      out.push(line);
      line = "";
    }
    while (!fits(w) && w.length > 1) {
      let n = w.length;
      while (n > 1 && !fits(w.slice(0, n))) n--;
      out.push(w.slice(0, n));
      w = w.slice(n);
    }
    line = w;
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

export function guestLinksPdf(message: string, items: ShareItem[]): Blob {
  type Page = { ops: string[]; links: { r: [number, number, number, number]; url: string }[] };
  const pages: Page[] = [];
  let page!: Page;
  let y = 0;
  const newPage = () => {
    page = { ops: [], links: [] };
    pages.push(page);
    y = M;
  };
  newPage();

  const f = (n: number) => n.toFixed(2);
  const INK = "0.08 0.13 0.17";
  const GREY = "0.35 0.42 0.47";
  const BLUE = "0.11 0.37 0.65";
  // Draws one line of text whose top is at y; returns its baseline (distance from the page top).
  const line = (font: "F1" | "F2", size: number, rgb: string, text: string, lead: number) => {
    const base = y + size;
    page.ops.push(`BT /${font} ${f(size)} Tf ${rgb} rg ${f(M)} ${f(PH - base)} Td (${esc(text)}) Tj ET`);
    y += lead;
    return base;
  };

  line("F2", 18, INK, "Guest links", 24);
  line("F1", 9, GREY, `${new Date().toLocaleDateString()}. View only, no download.`, 16);
  if (message.trim()) {
    wrap(message, 10, MAXW).forEach((t) => line("F1", 10, INK, t, 14));
    y += 6;
  }
  y += 8;

  for (const it of items) {
    const nameL = wrap(it.name, 12, MAXW, true);
    const subL = wrap(it.project, 9, MAXW);
    const urlL = wrap(it.url, 10, MAXW);
    const need = nameL.length * 16 + subL.length * 12 + urlL.length * 14 + 22;
    if (y + need > PH - M) newPage();
    nameL.forEach((t) => line("F2", 12, INK, t, 16));
    subL.forEach((t) => line("F1", 9, GREY, t, 12));
    y += 2;
    urlL.forEach((t) => {
      const base = line("F1", 10, BLUE, t, 14);
      const w = textW(t, 10);
      page.ops.push(`${BLUE} RG 0.5 w ${f(M)} ${f(PH - base - 2)} m ${f(M + w)} ${f(PH - base - 2)} l S`);
      page.links.push({ r: [M, PH - base - 3, M + w, PH - base + 9], url: it.url });
    });
    y += 14;
  }

  const objs: string[] = [
    "", // 1 catalog, filled below
    "", // 2 pages, filled below
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", // 3
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>", // 4
  ];
  const kids: number[] = [];
  for (const p of pages) {
    const content = p.ops.join("\n");
    const contentId = objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const annots = p.links.map((l) =>
      objs.push(
        `<< /Type /Annot /Subtype /Link /Rect [${l.r.map(f).join(" ")}] /Border [0 0 0] /A << /S /URI /URI (${esc(l.url)}) >> >>`,
      ),
    );
    kids.push(
      objs.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(PW)} ${f(PH)}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Annots [${annots.map((a) => `${a} 0 R`).join(" ")}] >>`,
      ),
    );
  }
  objs[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([Uint8Array.from(pdf, (ch) => ch.charCodeAt(0) & 255)], { type: "application/pdf" });
}