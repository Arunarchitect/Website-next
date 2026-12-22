// Paints the on-screen labels and measurements into a picture, for the Photo tool.
// Takes every element marked data-photo and draws it as it looks on the screen.
import type { Rect } from "./placing";

const SVG_STYLES = [
  "fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-opacity", "paint-order",
  "opacity", "font-size", "font-weight", "font-family", "text-anchor", "display", "visibility",
];

// `crop` is the framed part of `host` in px. Returns a transparent picture of width × height.
export async function paintOverlays(host: HTMLElement, crop: Rect, width: number, height: number) {
  const out = document.createElement("canvas");
  out.width = Math.round(width);
  out.height = Math.round(height);
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  const origin = host.getBoundingClientRect();
  const left = origin.left + crop.x;
  const top = origin.top + crop.y;
  ctx.scale(out.width / crop.w, out.height / crop.h);

  // Classes do not reach an svg that is drawn as a picture, so its styles are written into it.
  async function paintSvg(svg: SVGSVGElement) {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height || !svg.childNodes.length) return;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    const from = svg.querySelectorAll("*");
    copy.querySelectorAll<SVGElement>("*").forEach((el, i) => {
      const cs = getComputedStyle(from[i]);
      for (const k of SVG_STYLES) el.style.setProperty(k, cs.getPropertyValue(k));
    });
    copy.removeAttribute("style");
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", String(out.width));
    copy.setAttribute("height", String(out.height));
    copy.setAttribute("viewBox", `${left - r.left} ${top - r.top} ${crop.w} ${crop.h}`);
    copy.setAttribute("preserveAspectRatio", "none");
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    await img.decode();
    ctx!.drawImage(img, 0, 0, crop.w, crop.h);
  }

  // Word by word, where the browser put each word, so line breaks match the screen.
  function paintText(node: Text, cs: CSSStyleDeclaration) {
    ctx!.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx!.fillStyle = cs.color;
    ctx!.textBaseline = "middle";
    const range = document.createRange();
    for (const m of node.data.matchAll(/\S+/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const rects = [...range.getClientRects()];
      if (rects.length === 1) ctx!.fillText(m[0], rects[0].left - left, rects[0].top - top + rects[0].height / 2);
      else
        // A long word broken over lines: letter by letter.
        for (let i = 0; i < m[0].length; i++) {
          range.setStart(node, m.index + i);
          range.setEnd(node, m.index + i + 1);
          const r = range.getClientRects()[0];
          if (r) ctx!.fillText(m[0][i], r.left - left, r.top - top + r.height / 2);
        }
    }
  }

  async function paint(el: Element): Promise<void> {
    const cs = getComputedStyle(el);
    if (cs.display === "none") return;
    if (el instanceof SVGSVGElement) return paintSvg(el);
    const r = el.getBoundingClientRect();
    const x = r.left - left;
    const y = r.top - top;
    const shown = cs.visibility !== "hidden";
    ctx!.save();
    if (shown && r.width && r.height) {
      const radius = cs.borderTopLeftRadius.endsWith("%") ? r.width / 2 : parseFloat(cs.borderTopLeftRadius) || 0;
      const shape = new Path2D();
      shape.roundRect(x, y, r.width, r.height, Math.min(radius, r.width / 2, r.height / 2));
      ctx!.fillStyle = cs.backgroundColor;
      ctx!.fill(shape);
      const [bl, bt] = [parseFloat(cs.borderLeftWidth) || 0, parseFloat(cs.borderTopWidth) || 0];
      if (bt) {
        ctx!.strokeStyle = cs.borderTopColor;
        ctx!.lineWidth = bt;
        ctx!.stroke(shape);
      } else if (bl) {
        ctx!.save();
        ctx!.clip(shape);
        ctx!.fillStyle = cs.borderLeftColor;
        ctx!.fillRect(x, y, bl, r.height);
        ctx!.restore();
      }
      if (cs.overflowX === "hidden") {
        ctx!.beginPath();
        ctx!.rect(x, y, r.width, r.height);
        ctx!.clip();
      }
    }
    for (const child of [...el.childNodes]) {
      if (child instanceof Text) {
        if (shown) paintText(child, cs);
      } else if (child instanceof Element) await paint(child);
    }
    ctx!.restore();
  }

  for (const el of host.querySelectorAll("[data-photo]")) await paint(el);
  return out;
}
