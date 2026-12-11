"use client";

import { useEffect, useRef, useState } from "react";
import { IfcParser, extractPropertiesOnDemand } from "@ifc-lite/parser";
import { GeometryProcessor } from "@ifc-lite/geometry";
import { Renderer } from "@ifc-lite/renderer";

type Selection = {
  name: string;
  globalId: string;
  psets: ReturnType<typeof extractPropertiesOnDemand>;
};

export default function IfcViewer({ file }: { file: File }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("Loading model…");
  const [selection, setSelection] = useState<Selection | null>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
    host.appendChild(canvas);

    const abort = new AbortController();
    const { signal } = abort;
    let frame = 0;
    let observer: ResizeObserver | undefined;

    async function start() {
      if (!("gpu" in navigator)) {
        setStatus("This browser does not support WebGPU. Try a recent Chrome or Edge.");
        return;
      }

      const resize = () => {
        canvas.width = Math.max(1, canvas.clientWidth);
        canvas.height = Math.max(1, canvas.clientHeight);
      };
      resize();

      const renderer = new Renderer(canvas);
      const geometry = new GeometryProcessor();
      await Promise.all([renderer.init(), geometry.init()]);

      const buffer = await file.arrayBuffer();
      const store = await new IfcParser().parseColumnar(buffer);
      const result = await geometry.process(new Uint8Array(buffer));
      if (signal.aborted) return;

      renderer.loadGeometry(result);
      renderer.fitToView();
      observer = new ResizeObserver(resize);
      observer.observe(canvas);

      const selectedIds = new Set<number>();
      const draw = () => {
        renderer.render({ selectedIds });
        frame = requestAnimationFrame(draw);
      };
      draw();
      setStatus("");

      const camera = renderer.getCamera();
      let drag: { x: number; y: number; button: number } | null = null;
      let moved = 0;

      canvas.addEventListener("pointerdown", (e) => {
        canvas.setPointerCapture(e.pointerId);
        drag = { x: e.clientX, y: e.clientY, button: e.button };
        moved = 0;
      }, { signal });
      canvas.addEventListener("pointerup", () => { drag = null; }, { signal });
      canvas.addEventListener("pointercancel", () => { drag = null; }, { signal });
      canvas.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
        moved += Math.abs(dx) + Math.abs(dy);
        if (drag.button === 0) camera.orbit(dx, dy);
        else camera.pan(dx, dy);
      }, { signal });
      canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        camera.zoom(e.deltaY, false, e.clientX - r.left, e.clientY - r.top, r.width, r.height);
      }, { signal, passive: false });
      canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });

      canvas.addEventListener("click", async (e) => {
        if (moved > 4) return; // it was a drag
        const r = canvas.getBoundingClientRect();
        const hit = await renderer.pick(e.clientX - r.left, e.clientY - r.top);
        if (signal.aborted) return;
        selectedIds.clear();
        if (!hit) return setSelection(null);
        selectedIds.add(hit.expressId);
        setSelection({
          name: store.entities.getName(hit.expressId) || `#${hit.expressId}`,
          globalId: store.entities.getGlobalId(hit.expressId),
          psets: extractPropertiesOnDemand(store, hit.expressId),
        });
      }, { signal });
    }

    start().catch((err) => {
      console.error(err);
      if (!signal.aborted) setStatus("Could not load this model. See the browser console.");
    });

    return () => {
      abort.abort();
      cancelAnimationFrame(frame);
      observer?.disconnect();
      canvas.remove();
    };
  }, [file]);

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0, flexWrap: "wrap" }}>
      <div style={{ position: "relative", flex: "3 1 320px", minHeight: 320 }}>
        <div ref={hostRef} style={{ position: "absolute", inset: 0 }} />
        {status && <p style={{ position: "absolute", top: 12, left: 12 }}>{status}</p>}
      </div>
      {selection && (
        <aside style={{ flex: "1 1 260px", overflow: "auto", maxHeight: "100%", padding: 12 }}>
          <h3>{selection.name}</h3>
          <p>GlobalId: {selection.globalId}</p>
          {selection.psets.map((set) => (
            <section key={set.name}>
              <h4>{set.name}</h4>
              {set.properties.map((p) => (
                <div key={p.name}>{p.name}: {String(p.value ?? "-")}</div>
              ))}
            </section>
          ))}
        </aside>
      )}
    </div>
  );
}