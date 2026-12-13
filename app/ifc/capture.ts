// Photo tool: frame the view like a full-frame camera (36 x 24 mm) and download a PNG.
import type { Renderer } from "@ifc-lite/renderer";

const LENSES = [14, 20, 24, 35, 50, 85]; // mm
const LONG_SIDE = 2400; // pixels in the saved image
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
) {
  const camera = renderer.getCamera();
  let open = false;
  let busy = false;
  let lens = 35;
  let portrait = false;
  let aspect = 0;
  let normalFov = 0;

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
  const panel = make(
    "div",
    "position:absolute;left:50%;top:110px;transform:translateX(-50%);width:max-content;max-width:min(440px,calc(100% - 16px));max-height:calc(100% - 118px);overflow:auto;display:none;flex-wrap:wrap;justify-content:center;gap:4px;padding:6px;z-index:7",
    host,
  );
  panel.className = "ifc-glass";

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
  button("⬇ Save", panel, () => void save()).classList.add("on");
  const trigger = button("📷 Photo", host.querySelector(".ifc-mbar") ?? host, () => setOpen(!open));

  // Highlight the current choice in each row.
  const mark = () => {
    lensButtons.forEach((b, i) => b.classList.toggle("on", LENSES[i] === lens));
    aspectButtons.forEach((b, i) => b.classList.toggle("on", i === aspect));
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
    else camera.setFOV(normalFov);
    open = on;
    panel.style.display = on ? "flex" : "none";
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

  async function save() {
    if (busy) return;
    busy = true;
    const style = canvas.style.cssText;
    try {
      // Temporarily resize the canvas so the renderer draws at full picture size.
      const density = canvas.width / Math.max(canvas.clientWidth, 1);
      const long = LONG_SIDE / density;
      const ratio = shapeRatio();
      canvas.style.width = `${ratio >= 1 ? long : long * ratio}px`;
      canvas.style.height = `${ratio >= 1 ? long / ratio : long}px`;
      camera.setFOV(lensFov());
      await frames(5);
      const url = await renderer.captureScreenshot();
      if (!url) throw new Error("empty capture");
      const link = document.createElement("a");
      link.href = url;
      link.download = `view-${lens}mm-${ASPECTS[aspect].label.replace(":", "x")}-${Date.now()}.png`;
      link.click();
    } catch (e) {
      console.error(e);
      say("Could not save the picture");
    } finally {
      canvas.style.cssText = style;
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