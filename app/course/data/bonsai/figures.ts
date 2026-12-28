/**
 * Course diagrams, drawn as SVG and embedded as data URIs, so the demo needs no files in /public.
 * To use a photo or screenshot instead, put it in /public and write its path in the lesson.
 */

const INK = "#1E1E1A";
const BLUE = "#2C5F8A";
const DEEP = "#17324A";
const SLATE = "#6E6B62";
const LINE = "#CFC9B6";
const PALE = "#E9F0F5";
const SAND = "#EFE9DA";
const RUST = "#B8582F";
const GREEN = "#2F7A4F";

const svg = (w: number, h: number, body: string) =>
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="15" fill="${INK}">` +
      `<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 1L9 5L0 9" fill="none" stroke="context-stroke" stroke-width="1.6"/></marker></defs>` +
      `<rect width="${w}" height="${h}" fill="#FFFFFF"/>${body}</svg>`
  );

const text = (x: number, y: number, s: string, o = "") => `<text x="${x}" y="${y}" ${o}>${s}</text>`;
const mid = `text-anchor="middle"`;
const small = `font-size="13" fill="${SLATE}"`;
const bold = `font-weight="600"`;
const line = (x1: number, y1: number, x2: number, y2: number, o = `stroke="${INK}"`) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${o}/>`;
const rect = (x: number, y: number, w: number, h: number, o: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${o}/>`;
const box = (x: number, y: number, w: number, h: number, label: string, sub = "", fill = PALE) =>
  rect(x, y, w, h, `rx="6" fill="${fill}" stroke="${BLUE}"`) +
  text(x + w / 2, y + h / 2 + (sub ? -3 : 5), label, `${mid} ${bold}`) +
  (sub ? text(x + w / 2, y + h / 2 + 16, sub, `${mid} ${small}`) : "");

/* ---------- lesson 6 ---------- */
const georef = svg(
  760,
  400,
  line(70, 350, 700, 350, `stroke="${SLATE}" stroke-width="1.5" marker-end="url(#a)"`) +
    line(70, 350, 70, 40, `stroke="${SLATE}" stroke-width="1.5" marker-end="url(#a)"`) +
    text(700, 374, "Easting", `text-anchor="end" ${small}`) +
    text(82, 48, "Northing (grid north)", small) +
    line(300, 350, 300, 270, `stroke="${LINE}" stroke-dasharray="5 5"`) +
    line(70, 270, 300, 270, `stroke="${LINE}" stroke-dasharray="5 5"`) +
    text(300, 374, "E 500.000", `${mid} ${small}`) +
    text(82, 262, "N 800.000", small) +
    `<g transform="translate(300 270) rotate(-30)">` +
    rect(0, -160, 180, 160, `fill="${PALE}" stroke="${BLUE}" stroke-width="2"`) +
    line(0, 0, 285, 0, `stroke="${RUST}" stroke-width="2.5" marker-end="url(#a)"`) +
    line(0, 0, 0, -215, `stroke="${GREEN}" stroke-width="2.5" marker-end="url(#a)"`) +
    text(90, -75, "Building", `${mid} ${bold}`) +
    `</g>` +
    line(300, 270, 440, 270, `stroke="${SLATE}" stroke-dasharray="4 4"`) +
    `<path d="M390 270 A90 90 0 0 0 377.9 225" fill="none" stroke="${INK}" stroke-width="1.5"/>` +
    text(398, 254, "30°", bold) +
    text(560, 128, "Project X", `fill="${RUST}" ${bold}`) +
    text(180, 92, "Project Y", `fill="${GREEN}" ${bold} text-anchor="end"`) +
    text(180, 111, "(project north)", `${small} text-anchor="end"`) +
    `<circle cx="300" cy="270" r="6" fill="${INK}"/>` +
    text(288, 296, "Origin A/1", `text-anchor="end" ${bold}`)
);

/* ---------- lesson 7 ---------- */
const solid = `stroke="${DEEP}" stroke-width="1.5"`;
const dash = `stroke="${RUST}" stroke-width="1.5" stroke-dasharray="6 5"`;
const tree = svg(
  760,
  430,
  line(380, 56, 380, 84, solid) +
    line(380, 124, 380, 152, solid) +
    `<path d="M380 192V212M190 212H570M190 212V232M570 212V232" fill="none" ${solid}/>` +
    `<path d="M190 280V300M100 300H190M100 300V326" fill="none" ${solid}/>` +
    `<path d="M210 280V312M210 312H280M280 312V326" fill="none" ${dash}/>` +
    `<path d="M550 280V300M480 300H550M480 300V326" fill="none" ${solid}/>` +
    `<path d="M570 280V312M570 312H660M660 312V326" fill="none" ${dash}/>` +
    box(290, 16, 180, 40, "IfcProject") +
    box(290, 84, 180, 40, "IfcSite") +
    box(290, 152, 180, 40, "IfcBuilding") +
    box(90, 232, 200, 48, "Ground Floor", "IfcBuildingStorey") +
    box(470, 232, 200, 48, "First Floor", "IfcBuildingStorey") +
    box(20, 326, 160, 52, "Spaces", "G01, G02, G03…", "#FFFFFF") +
    box(200, 326, 160, 52, "Elements", "walls, slabs, doors", SAND) +
    box(400, 326, 160, 52, "Spaces", "F01, F02, F03…", "#FFFFFF") +
    box(580, 326, 160, 52, "Elements", "walls, slabs, doors", SAND) +
    line(120, 408, 165, 408, solid) +
    text(175, 413, "decomposition (part of)", small) +
    line(410, 408, 455, 408, dash) +
    text(465, 413, "containment (located in)", small)
);

const levels = svg(
  760,
  400,
  // first floor
  rect(130, 78, 400, 8, `fill="${RUST}"`) +
    rect(130, 86, 400, 26, `fill="${SAND}" stroke="${INK}" stroke-width="1.5"`) +
    text(330, 104, "structural slab 150", `${mid} font-size="13"`) +
    text(330, 70, "floor finish 50", `${mid} font-size="13" fill="${RUST}"`) +
    // ground floor
    rect(130, 330, 400, 8, `fill="${RUST}"`) +
    rect(130, 338, 400, 26, `fill="${SAND}" stroke="${INK}" stroke-width="1.5"`) +
    // walls
    rect(130, 112, 34, 226, `fill="${PALE}" stroke="${INK}" stroke-width="1.5"`) +
    rect(496, 112, 34, 226, `fill="${PALE}" stroke="${INK}" stroke-width="1.5"`) +
    // clear height
    line(330, 116, 330, 326, `stroke="${BLUE}" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"`) +
    text(342, 226, "clear height 2.950", `fill="${BLUE}" ${bold}`) +
    // floor to floor
    line(76, 80, 76, 328, `stroke="${INK}" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"`) +
    line(60, 78, 126, 78, `stroke="${LINE}"`) +
    line(60, 330, 126, 330, `stroke="${LINE}"`) +
    text(64, 208, "3.150", `${mid} ${bold} transform="rotate(-90 64 208)"`) +
    // level marks
    line(534, 78, 570, 62, `stroke="${SLATE}"`) +
    text(576, 60, "FFL First Floor +3.150", bold) +
    line(534, 87, 570, 90, `stroke="${SLATE}"`) +
    text(576, 95, "SSL +3.100") +
    line(534, 112, 570, 126, `stroke="${SLATE}"`) +
    text(576, 131, "underside +2.950") +
    line(534, 330, 570, 314, `stroke="${SLATE}"`) +
    text(576, 312, "FFL Ground ±0.000", bold) +
    line(534, 339, 570, 348, `stroke="${SLATE}"`) +
    text(576, 353, "SSL −0.050") +
    text(130, 388, "FFL = finished floor level, SSL = structural slab level. Not to scale.", small)
);

/* ---------- lesson 9 ---------- */
const wallAt = (x: number, off: number, name: string, key: string) =>
  rect(x, 110 + off, 200, 60, `fill="${PALE}" stroke="${INK}" stroke-width="1.5"`) +
  line(x - 14, 170, x + 214, 170, `stroke="${RUST}" stroke-width="2.5" stroke-dasharray="10 5"`) +
  text(x + 100, 280, name, `${mid} ${bold}`) +
  text(x + 100, 301, key, `${mid} ${small}`);
const baseline = svg(
  760,
  350,
  text(380, 40, "outside", `${mid} ${small}`) +
    wallAt(30, 60, "Exterior", "Shift + X") +
    wallAt(280, 30, "Centre", "Shift + C") +
    wallAt(530, 0, "Interior", "Shift + V") +
    text(380, 254, "inside", `${mid} ${small}`) +
    line(262, 322, 302, 322, `stroke="${RUST}" stroke-width="2.5" stroke-dasharray="10 5"`) +
    text(312, 327, "reference line (plan view)", small)
);

/* ---------- lesson 11 ---------- */
const stair = (() => {
  const r = 12; // riser 150 mm
  const g = 24; // going 270 mm, slightly stretched
  let flight1 = `M130 340`;
  for (let i = 0; i < 11; i++) flight1 += ` v${-r}` + (i < 10 ? ` h${g}` : "");
  const x1 = 130 + 10 * g;
  const y1 = 340 - 11 * r;
  let flight2 = `M${x1} ${y1}`;
  for (let i = 0; i < 10; i++) flight2 += ` v${-r}` + (i < 9 ? ` h${-g}` : "");
  const x2 = x1 - 9 * g;
  const y2 = y1 - 10 * r;
  return svg(
    760,
    400,
    line(40, 340, 620, 340, `stroke="${INK}" stroke-width="3"`) +
      line(40, y2, x2, y2, `stroke="${INK}" stroke-width="3"`) +
      `<path d="${flight2}" fill="none" stroke="${SLATE}" stroke-width="2"/>` +
      `<path d="${flight1}" fill="none" stroke="${BLUE}" stroke-width="3"/>` +
      line(x1, y1, x1 + 90, y1, `stroke="${INK}" stroke-width="3"`) +
      text(x1 + 45, y1 - 10, "landing 1000", `${mid} font-size="13"`) +
      text(300, 312, "flight 1: 11 risers, 10 goings", `fill="${BLUE}" ${bold}`) +
      text(230, 118, "flight 2: 10 risers, 9 goings", `fill="${SLATE}" ${bold}`) +
      line(540, y2 + 2, 540, 338, `stroke="${INK}" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"`) +
      text(552, 210, "21 × 150 = 3150", bold) +
      line(500, y1 + 2, 500, 338, `stroke="${SLATE}" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"`) +
      text(552, 290, "to landing: 1650", small) +
      line(130, 366, x1, 366, `stroke="${INK}" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"`) +
      text(250, 388, "10 × 270 = 2700", `${mid} ${bold}`) +
      text(44, y2 - 10, "First Floor +3.150", `font-size="13"`) +
      text(44, 332, "±0.000", `font-size="13"`)
  );
})();

/* ---------- lesson 12 ---------- */
const arrow = `stroke="${DEEP}" stroke-width="2" marker-end="url(#a)"`;
const opening = svg(
  760,
  300,
  rect(40, 60, 170, 120, `fill="${SAND}" stroke="${INK}" stroke-width="2"`) +
    rect(345, 84, 60, 96, `fill="#FFFFFF" stroke="${RUST}" stroke-width="2" stroke-dasharray="7 5"`) +
    rect(590, 84, 60, 96, `fill="${PALE}" stroke="${BLUE}" stroke-width="2"`) +
    `<circle cx="640" cy="134" r="3" fill="${BLUE}"/>` +
    text(125, 210, "Wall", `${mid} ${bold}`) +
    text(125, 230, "IfcWall", `${mid} ${small}`) +
    text(375, 210, "Opening", `${mid} ${bold}`) +
    text(375, 230, "IfcOpeningElement", `${mid} ${small}`) +
    text(620, 210, "Door", `${mid} ${bold}`) +
    text(620, 230, "IfcDoor", `${mid} ${small}`) +
    line(220, 130, 333, 130, arrow) +
    line(417, 130, 578, 130, arrow) +
    text(277, 118, "is cut by", mid) +
    text(277, 152, "IfcRelVoids…", `${mid} ${small}`) +
    text(497, 118, "is filled by", mid) +
    text(497, 152, "IfcRelFills…", `${mid} ${small}`) +
    text(380, 278, "The wall keeps its full shape. The hole is a separate object.", `${mid} ${small}`)
);

/* ---------- lesson 14 ---------- */
const layers = svg(
  760,
  310,
  rect(200, 40, 24, 170, `fill="${SAND}" stroke="${INK}" stroke-width="1.5"`) +
    rect(224, 40, 272, 170, `fill="${PALE}" stroke="${INK}" stroke-width="1.5"`) +
    [0, 1, 2, 3, 4].map((i) => line(224, 74 + i * 34, 496, 74 + i * 34, `stroke="${LINE}"`)).join("") +
    rect(496, 40, 24, 170, `fill="${SAND}" stroke="${INK}" stroke-width="1.5"`) +
    text(100, 120, "outside", `${mid} ${small}`) +
    text(610, 120, "inside", `${mid} ${small}`) +
    text(360, 134, "masonry 170", `${mid} ${bold}`) +
    line(212, 212, 180, 246, `stroke="${SLATE}"`) +
    text(174, 262, "plaster 15", mid) +
    line(508, 212, 540, 246, `stroke="${SLATE}"`) +
    text(546, 262, "plaster 15", mid) +
    line(200, 236, 520, 236, `stroke="${INK}" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"`) +
    text(360, 258, "15 + 170 + 15 = 200 mm", `${mid} ${bold}`) +
    text(360, 294, "Section, not to scale", `${mid} ${small}`)
);

/* ---------- lesson 16 ---------- */
const drawings = svg(
  760,
  230,
  box(16, 70, 124, 60, "IFC model", "the source") +
    box(170, 70, 124, 60, "Drawing", "camera + scale") +
    box(324, 70, 124, 60, "SVG", "lines + hatches", "#FFFFFF") +
    box(478, 70, 124, 60, "Sheet", "title block", "#FFFFFF") +
    box(632, 70, 112, 60, "PDF", "issued", SAND) +
    line(142, 100, 168, 100, arrow) +
    line(296, 100, 322, 100, arrow) +
    line(450, 100, 476, 100, arrow) +
    line(604, 100, 630, 100, arrow) +
    `<path d="M688 132V178H78V134" fill="none" stroke="${RUST}" stroke-width="1.5" stroke-dasharray="6 5" marker-end="url(#a)"/>` +
    text(384, 200, "Found a mistake? Correct it in the model, then generate again.", `${mid} fill="${RUST}"`) +
    text(386, 48, "style sheet (CSS)", `${mid} ${small}`) +
    line(386, 53, 386, 68, `stroke="${SLATE}" stroke-width="1.5" marker-end="url(#a)"`)
);

/* ---------- course card: the course house, isometric ---------- */
const thumb = (() => {
  // isometric projection of model metres to picture units
  const P = (x: number, y: number, z: number) =>
    `${(400 + (x - y) * 0.866 * 26).toFixed(1)},${(390 + (x + y) * 0.5 * 26 - z * 26).toFixed(1)}`;
  const poly = (pts: string[], fill: string, sw = 2) =>
    `<polygon points="${pts.join(" ")}" fill="${fill}" stroke="${DEEP}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  // two visible faces: y = 8 (left) and x = 9 (right)
  const left = (x0: number, x1: number, z0: number, z1: number, fill: string, sw?: number) =>
    poly([P(x0, 8, z0), P(x1, 8, z0), P(x1, 8, z1), P(x0, 8, z1)], fill, sw);
  const right = (y0: number, y1: number, z0: number, z1: number, fill: string, sw?: number) =>
    poly([P(9, y0, z0), P(9, y1, z0), P(9, y1, z1), P(9, y0, z1)], fill, sw);
  return (
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-29 172 880 550" width="880" height="550">` +
        poly([P(-3, -3, -0.45), P(12, -3, -0.45), P(12, 11, -0.45), P(-3, 11, -0.45)], "#DCE7EE", 1.5) +
        left(0, 9, -0.45, 7.25, "#F7F5EF") +
        right(0, 8, -0.45, 7.25, "#E4DDCB") +
        poly([P(0, 0, 7.25), P(9, 0, 7.25), P(9, 8, 7.25), P(0, 8, 7.25)], "#FFFFFF") +
        poly([P(0.4, 0.4, 7.25), P(8.6, 0.4, 7.25), P(8.6, 7.6, 7.25), P(0.4, 7.6, 7.25)], "#EEF3F6", 1.5) +
        left(0, 9, 3.0, 3.15, "#CFC9B6", 1.5) +
        right(0, 8, 3.0, 3.15, "#CFC9B6", 1.5) +
        left(1, 2.5, 0.9, 2.1, "#7FA8C4") +
        left(6.4, 7.9, 0.9, 2.1, "#7FA8C4") +
        left(4, 5, 0, 2.1, "#B8582F") +
        left(1, 2.5, 4.05, 5.25, "#7FA8C4") +
        left(6.4, 7.9, 4.05, 5.25, "#7FA8C4") +
        right(1.2, 2.7, 0.9, 2.1, "#5F8DAC") +
        right(5.2, 6.7, 0.9, 2.1, "#5F8DAC") +
        right(1.2, 2.7, 4.05, 5.25, "#5F8DAC") +
        right(5.2, 6.7, 4.05, 5.25, "#5F8DAC") +
        `</svg>`
    )
  );
})();

export const FIG = { georef, tree, levels, baseline, stair, opening, layers, drawings, thumb };
