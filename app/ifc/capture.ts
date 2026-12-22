// Photo tool: frame the view like a full-frame camera (36 x 24 mm) and download a PNG.
import type { Renderer } from "@ifc-lite/renderer";
import { paintOverlays } from "./overlay";
import { SHOOTING } from "./placing";

const LENSES = [14, 20, 24, 35, 50, 85]; // mm
const LONG_SIDE = 2400; // pixels in the saved image
const LABEL_SIDE = 1300; // labels are laid out for a picture this long, then enlarged: higher = smaller labels
const ASPECTS = [
  { label: "3:2", r: 3 / 2 },
  { label: "4:3", r: 4 / 3 },
  { label: "16:9", r: 16 / 9 },
  { label: "1:1", r: 1 },
  { label: "5:4", r: 5 / 4 },
  { label: "2.39:1", r: 2.39 },
];

export function createCapture(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  say: (msg: string) => void,
  signal: AbortSignal,
  labelsReady: () => boolean, // labels are placed for the current view
) {
  const camera = renderer.getCamera();
  let open = false;
  let busy = false;
  let lens = 35;
  let portrait = false;
  let aspect = 0;
  let normalFov = 0;
  let labels = true; // draw labels and measurements into the picture

  const make = (tag: string, css: string, parent: HTMLElement) => {
    const el = document.createElement(tag);
    el.style.cssText = css;
    parent.appendChild(el);
    return el;
  };
  const button = (label: string, parent: Element, onClick: () => void) => {
    const el = make("button", "flex:0 0 auto;min-height:36px;padding:0 10px", parent as HTMLElement) as HTMLButtonElement;
    el.type = "button";
    el.className = "ifc-act";
    el.textContent = label;
    el.onclick = onClick;
    return el;
  };

  // Framing guide: what is inside the rectangle is what gets saved.
  const guide = make(
    "div",
    "position:absolute;display:none;pointer-events:none;z-index:4;border:1px solid #fff;box-shadow:0 0 0 9999px rgba(0,0,0,.4)",
    host,
  );
  guide.className = "ifc-photo-frame"; // label cards stay inside it
  const panel = make(
    "div",
    "",
    host,
  );
  panel.className = "ifc-photo ifc-glass";

  const lensButtons = LENSES.map((mm) =>
    button(`${mm}mm`, panel, () => {
      lens = mm;
      mark();
    }),
  );
  const newRow = () => make("div", "flex-basis:100%;height:0", panel);
  newRow();
  const aspectButtons = ASPECTS.map((a, i) =>
    button(a.label, panel, () => {
      aspect = i;
      mark();
    }),
  );
  newRow();
  const shapeButtons = ["Landscape", "Portrait"].map((label, i) =>
    button(label, panel, () => {
      portrait = i === 1;
      mark();
    }),
  );
  button("Level", panel, () => {
    // A level camera keeps vertical lines vertical.
    const p = camera.getPosition();
    const t = camera.getTarget();
    camera.setTarget(t.x, p.y, t.z);
  });
  const labelsBtn = button("Labels", panel, () => {
    labels = !labels;
    mark();
  });
  labelsBtn.title = "Include labels and measurements";
  button("⬇ Save", panel, () => void save()).classList.add("on");
  button("✕", panel, () => setOpen(false)).setAttribute("aria-label", "Close photo");
  const trigger = button("📷 Photo", host.querySelector(".ifc-mbar") ?? host, () => setOpen(!open));

  // Highlight the current choice in each row.
  const mark = () => {
    lensButtons.forEach((b, i) => b.classList.toggle("on", LENSES[i] === lens));
    aspectButtons.forEach((b, i) => b.classList.toggle("on", i === aspect));
    labelsBtn.classList.toggle("on", labels);
    shapeButtons.forEach((b, i) => b.classList.toggle("on", (i === 1) === portrait));
  };

  // Width / height of the saved picture.
  const shapeRatio = () => (portrait ? 1 / ASPECTS[aspect].r : ASPECTS[aspect].r);

  // Vertical field of view: the largest crop of a 36 x 24 mm sensor with this shape.
  const lensFov = () => {
    const r = ASPECTS[aspect].r;
    const long = r >= 1.5 ? 36 : 24 * r;
    const short = long / r;
    return 2 * Math.atan((portrait ? long : short) / (2 * lens));
  };

  function setOpen(on: boolean) {
    if (on) normalFov = camera.getFOV();
    else if (open) camera.setFOV(normalFov);
    open = on;
    panel.classList.toggle("open", on);
    guide.style.display = on ? "block" : "none";
    trigger.classList.toggle("on", on);
    mark();
  }

  // Call every frame, before rendering.
  function update() {
    if (!open || busy) return;
    const W = host.clientWidth;
    const H = host.clientHeight;
    const ratio = shapeRatio();
    const h = Math.min(H * 0.9, (W * 0.9) / ratio);
    const w = h * ratio;
    guide.style.left = `${(W - w) / 2}px`;
    guide.style.top = `${(H - h) / 2}px`;
    guide.style.width = `${w}px`;
    guide.style.height = `${h}px`;
    // Widen the on-screen view so that the rectangle shows exactly the lens view.
    camera.setFOV(2 * Math.atan(Math.tan(lensFov() / 2) * (H / h)));
  }

  const frames = (n: number) =>
    new Promise<void>((done) => {
      const tick = () => (--n <= 0 ? done() : void requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });

  // The drawing buffer follows the canvas a little later. Wait for it, then for two drawn frames,
  // so the model and its labels show the same view.
  const settle = async (density: number) => {
    for (let i = 0; i < 40 && Math.abs(canvas.width - canvas.clientWidth * density) > 2; i++) await frames(1);
    await frames(3);
  };

  async function save() {
    if (busy) return;
    await settle(canvas.width / Math.max(canvas.clientWidth, 1));
    if (busy || !open) return;
    busy = true;
    const style = canvas.style.cssText;
    const screenFov = camera.getFOV();
    const screenDensity = canvas.width / Math.max(canvas.clientWidth, 1);
    try {
      // Temporarily resize the canvas so the renderer draws at full picture size.
      const density = screenDensity;
      const ratio = shapeRatio();
      const sizeOf = (long: number) => ({
        w: Math.round(ratio >= 1 ? long : long * ratio),
        h: Math.round(ratio >= 1 ? long / ratio : long),
      });
      const setSize = async (long: number) => {
        const { w, h } = sizeOf(long);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        await settle(density);
      };
      camera.setFOV(lensFov());
      // Labels first, laid out anew for the picture. The screen may be a small phone, where most
      // of them would not fit and the few that do would come out huge.
      let notes: HTMLCanvasElement | null = null;
      if (labels) {
        host.classList.add(SHOOTING);
        await setSize(LABEL_SIDE);
        for (let i = 0; i < 240 && !labelsReady(); i++) await frames(1);
        await frames(2);
        const full = sizeOf(LONG_SIDE);
        notes = await paintOverlays(host, { x: 0, y: 0, ...sizeOf(LABEL_SIDE) }, full.w, full.h);
      }
      await setSize(LONG_SIDE / density);
      await frames(2);
      let url = await renderer.captureScreenshot();
      if (!url) throw new Error("empty capture");
      if (notes) {
        const model = new Image();
        model.src = url;
        await model.decode();
        const sheet = document.createElement("canvas");
        sheet.width = model.naturalWidth;
        sheet.height = model.naturalHeight;
        const ctx = sheet.getContext("2d");
        if (ctx) {
          ctx.drawImage(model, 0, 0);
          ctx.drawImage(notes, 0, 0, sheet.width, sheet.height);
          url = sheet.toDataURL("image/png");
        }
      }
      const link = document.createElement("a");
      link.href = url;
      link.download = `view-${lens}mm-${ASPECTS[aspect].label.replace(":", "x")}-${Date.now()}.png`;
      link.click();
    } catch (e) {
      console.error(e);
      say("Could not save the picture");
    } finally {
      host.classList.remove(SHOOTING);
      canvas.style.cssText = style;
      camera.setFOV(screenFov);
      await settle(screenDensity);
      busy = false;
    }
  }

  signal.addEventListener("abort", () => {
    guide.remove();
    panel.remove();
    trigger.remove();
  });

  return { update };
}