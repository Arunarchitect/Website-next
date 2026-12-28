// Downloads a stored model, shared by the viewer and the Space dashboard.
import { ifcEndpoints } from "./loadModel";
import type { IfcSource } from "./loadModel";

// Gets the viewer code and its 3D engine ready while the model is still downloading.
// Only a head start: if it fails, the viewer loads them itself as before.
export function warmUp() {
  void import("./IfcViewer").catch(() => {});
  void import("@ifc-lite/geometry")
    .then((m) => new m.GeometryProcessor().init())
    .catch(() => {});
}

// `size` is the real file size. The server sends a compressed copy, so its
// content-length is smaller than what arrives here and can't be used for the bar.
export async function readWithProgress(
  res: Response,
  onPct: (p: number | null) => void,
  size?: number,
) {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = size || Number(res.headers.get("content-length")) || 0;
  const reader = res.body?.getReader();
  if (!reader || !total) {
    onPct(null); // size unknown: show an indeterminate bar
    return res.blob();
  }
  const chunks: Uint8Array[] = [];
  let got = 0;
  let shown = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    const pct = Math.min(100, Math.floor((got / total) * 100));
    if (pct !== shown) onPct((shown = pct)); // redraw only when the number changes
  }
  return new Blob(chunks as BlobPart[]);
}

// onPct: 0-100, or null while the size or progress is not known.
export async function downloadModel(
  src: IfcSource,
  signal: AbortSignal,
  onPct: (p: number | null) => void,
): Promise<File> {
  warmUp();
  const { metaUrl, fileUrl, init } = ifcEndpoints(src, signal);
  const fileReq = fetch(fileUrl, init); // both at once: no waiting for the details first
  fileReq.catch(() => {}); // reported below, or replaced by the clearer message
  const metaRes = await fetch(metaUrl, init);
  if (!metaRes.ok) {
    throw new Error(
      metaRes.status === 404
        ? "Model not found, or you do not have access."
        : metaRes.status === 401
          ? "Sign in to open this model."
          : "Could not load the model.",
    );
  }
  const meta = (await metaRes.json()) as { name: string; size?: number };
  const res = await fileReq;
  if (!res.ok) throw new Error("Could not download the model file.");
  const blob = await readWithProgress(res, onPct, meta.size);
  return new File([blob], /\.ifc$/i.test(meta.name) ? meta.name : `${meta.name}.ifc`);
}
