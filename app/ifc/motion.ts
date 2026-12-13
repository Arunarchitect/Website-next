import type { Renderer } from "@ifc-lite/renderer";
import { clamp, LOOK_SENS } from "./ifc-utils";
import type { Mode } from "./ifc-utils";

const RAD = Math.PI / 180;

type Permissioned = { requestPermission?: () => Promise<"granted" | "denied"> };

export function createMotion(
  host: HTMLElement,
  camera: ReturnType<Renderer["getCamera"]>,
  mode: () => Mode,
  say: (msg: string) => void,
  signal: AbortSignal,
) {
  let active = false;
  let offset: number | null = null;
  let reading: { yaw: number; pitch: number } | null = null;
  // Buttons join the measure toolbar, so the existing layout places them.
  const bar = host.querySelector(".ifc-mbar") ?? host;
  const button = (label: string, onClick: () => void) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "ifc-act";
    el.style.padding = "0 10px";
    el.style.display = "none";
    el.textContent = label;
    el.onclick = onClick;
    bar.appendChild(el);
    return el;
  };

  const lookBtn = button("📱 Tilt look", () => (active ? stop() : start()));
  async function start() {
    try {
      // iOS only allows these requests directly from a tap.
      const asks = [window.DeviceOrientationEvent]
        .map((e) => (e as unknown as Permissioned | undefined)?.requestPermission?.())
        .filter(Boolean);
      if ((await Promise.all(asks)).includes("denied")) return say("Motion access was denied");
    } catch {
      return say("Motion sensors are not available");
    }
    active = true;
    offset = null;
    reading = null;
    lookBtn.classList.add("on");
    setTimeout(() => {
      if (active && !reading) say("No sensor data. Use a phone over HTTPS.");
    }, 1500);
  }

  function stop() {
    active = false;
    lookBtn.classList.remove("on");
  }

  window.addEventListener(
    "deviceorientation",
    (e) => {
      if (!active || e.alpha === null || e.beta === null || e.gamma === null) return;
      const a = e.alpha * RAD;
      const b = e.beta * RAD;
      const g = e.gamma * RAD;
      // Direction out of the back of the phone (east, north, up).
      const east = -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a);
      const north = -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a);
      const up = -Math.cos(g) * Math.cos(b);
      reading = { yaw: Math.atan2(east, -north), pitch: Math.asin(clamp(up, -1, 1)) };
    },
    { signal },
  );

  return {
    get active() {
      return active;
    },
    // Drag sideways to re-align the model with the room you are standing in.
    turn(dx: number) {
      if (offset !== null) offset -= dx * LOOK_SENS;
    },
    // Call every frame, before moving.
    update() {
      const m = mode();
      const moving = m === "walk" || m === "fly";
      lookBtn.style.display = moving ? "" : "none";
      if (!moving && active) stop();
      if (!active || !reading) return;

      const p = camera.getPosition();
      const t = camera.getTarget();
      // Start from the direction you were already facing.
      if (offset === null) offset = Math.atan2(t.x - p.x, t.z - p.z) - reading.yaw;
      const yaw = reading.yaw + offset;
      const pitch = clamp(reading.pitch, -1.5, 1.5);
      const d = Math.max(Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z), 0.5);
      camera.setTarget(
        p.x + Math.sin(yaw) * Math.cos(pitch) * d,
        p.y + Math.sin(pitch) * d,
        p.z + Math.cos(yaw) * Math.cos(pitch) * d,
      );
    },
  };
}