// Fetch helpers for models stored in the Django `ifc` app.
// Logged-in users: ?model=<id>  (Bearer token from localStorage, like the rest of the site)
// Guests:          ?guest=<code> (no token, view only)
const API = (process.env.NEXT_PUBLIC_HOST ?? "").replace(/\/$/, "");

// Same token your login stores in localStorage.
export function authHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = window.localStorage.getItem("access");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export type IfcSource = { model?: string | null; guest?: string | null };

export function ifcEndpoints(src: IfcSource, signal?: AbortSignal) {
  const guest = src.guest;
  if (!guest && !src.model) throw new Error("No model selected.");
  const base = guest ? `${API}/api/ifc/guest/${guest}` : `${API}/api/ifc/${src.model}`;
  const init: RequestInit = { headers: guest ? {} : authHeader(), signal };
  return { metaUrl: `${base}/`, fileUrl: `${base}/file/`, init, canDownload: !guest };
}

export type LoadedIfc = {
  name: string;
  projectName: string;
  buffer: ArrayBuffer;
  canDownload: boolean;
};

export async function loadIfc(src: IfcSource, signal?: AbortSignal): Promise<LoadedIfc> {
  const { metaUrl, fileUrl, init, canDownload } = ifcEndpoints(src, signal);

  const metaRes = await fetch(metaUrl, init);
  if (!metaRes.ok) throw new Error(metaRes.status === 404 ? "Model not found." : "Could not load model.");
  const meta = (await metaRes.json()) as { name: string; project_name: string };

  const fileRes = await fetch(fileUrl, init);
  if (!fileRes.ok) throw new Error("Could not download the model file.");

  return { name: meta.name, projectName: meta.project_name, buffer: await fileRes.arrayBuffer(), canDownload };
}