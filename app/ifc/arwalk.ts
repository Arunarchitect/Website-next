/* eslint-disable @typescript-eslint/no-explicit-any */
// Real-scale walking: ARCore (through WebXR) tracks the phone and the model camera follows it.
import type { Renderer } from "@ifc-lite/renderer";
import { clamp, LOOK_SENS } from "./ifc-utils";
import type { Mode } from "./ifc-utils";

const EYE = 1.6; // keep equal to EYE in walk.ts
const NUDGE = 0.8; // m/s when lining the model up with the joystick

export function createArWalk(
  host: HTMLElement,
  camera: ReturnType<Renderer["getCamera"]>,
  mode: () => Mode,
  say: (msg: string) => void,
  signal: AbortSignal,
) {
  const xr = (navigator as any).xr;
  let session: any = null;
  let starting = false;
  let supported = false;
  let offset: number | null = null; // model heading minus real heading
  let prev: { x: number; y: number; z: number } | null = null;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "ifc-act";
  button.style.cssText = "padding:0 10px;display:none";
  button.textContent = "🚶 Real walk";
  (host.querySelector(".ifc-mbar") ?? host).appendChild(button);
  button.onclick = () => {
    if (session) session.end();
    else if (supported) start();
    else say("Real walk needs Android Chrome, HTTPS and Google Play Services for AR.");
  };

  xr?.isSessionSupported("immersive-ar").then((ok: boolean) => (supported = ok));

  const shift = (dx: number, dy: number, dz: number) => {
    const p = camera.getPosition();
    const t = camera.getTarget();
    camera.setPosition(p.x + dx, p.y + dy, p.z + dz);
    camera.setTarget(t.x + dx, t.y + dy, t.z + dz);
  };

  async function start() {
    if (starting) return;
    starting = true;
    try {
      const s = await xr.requestSession("immersive-ar", {
        requiredFeatures: ["dom-overlay", "local-floor"],
        domOverlay: { root: host.parentElement }, // keeps the viewer on screen
      });
      // WebXR needs a layer and its own frame loop, even though the viewer draws the model.
      const gl = document.createElement("canvas").getContext("webgl", { xrCompatible: true } as any) as any;
      await gl.makeXRCompatible();
      s.updateRenderState({ baseLayer: new (window as any).XRWebGLLayer(s, gl) });
      const space = await s.requestReferenceSpace("local-floor");

      offset = null;
      prev = null;
      let floor = 0; // model height that matches the real floor
      s.addEventListener("end", () => {
        session = null;
        button.classList.remove("on");
      });
      session = s;
      button.classList.add("on");
      say("Stand still, then drag and use the stick to line up the model.");

      const onFrame = (_: number, frame: any) => {
        s.requestAnimationFrame(onFrame);
        const pose = frame.getViewerPose(space);
        if (!pose) return;
        const at = pose.transform.position;
        const m = pose.transform.matrix;
        const fx = -m[8];
        const fy = -m[9];
        const fz = -m[10];
        const yaw = Math.atan2(fx, fz);
        const p = camera.getPosition();

        if (offset === null) {
          const t = camera.getTarget();
          offset = Math.atan2(t.x - p.x, t.z - p.z) - yaw;
          floor = p.y - EYE;
          shift(0, floor + at.y - p.y, 0); // eye height = real phone height
        }
        if (prev) {
          const dx = at.x - prev.x;
          const dy = at.y - prev.y;
          const dz = at.z - prev.z;
          // skip sudden jumps when tracking recovers
          if (Math.hypot(dx, dy, dz) < 1) {
            const c = Math.cos(offset);
            const sn = Math.sin(offset);
            shift(dx * c + dz * sn, dy, dz * c - dx * sn);
          }
        }
        prev = { x: at.x, y: at.y, z: at.z };

        const now = camera.getPosition();
        const pitch = clamp(Math.asin(clamp(fy, -1, 1)), -1.5, 1.5);
        const heading = yaw + offset;
        camera.setTarget(
          now.x + Math.sin(heading) * Math.cos(pitch) * 3,
          now.y + Math.sin(pitch) * 3,
          now.z + Math.cos(heading) * Math.cos(pitch) * 3,
        );
      };
      s.requestAnimationFrame(onFrame);
    } catch (e) {
      console.error(e);
      say("Could not start AR tracking. Check camera permission and AR support.");
    } finally {
      starting = false;
    }
  }

  signal.addEventListener("abort", () => {
    session?.end();
    button.remove();
  });

  return {
    get active() {
      return !!session;
    },
    // Drag to rotate the model around you.
    turn(dx: number) {
      if (offset !== null) offset -= dx * LOOK_SENS;
    },
    // Joystick (and Fly arrows) slide the model to line it up.
    nudge(mx: number, my: number, mv: number, dt: number) {
      if (!mx && !my && !mv) return;
      const p = camera.getPosition();
      const t = camera.getTarget();
      const len = Math.hypot(t.x - p.x, t.z - p.z) || 1;
      const fx = (t.x - p.x) / len;
      const fz = (t.z - p.z) / len;
      const d = NUDGE * dt;
      shift((fx * my - fz * mx) * d, mv * d, (fz * my + fx * mx) * d);
    },
    // Call every frame.
    update() {
      const moving = mode() === "walk" || mode() === "fly";
      button.style.display = moving ? "" : "none";
      if (!moving && session) session.end();
    },
  };
}