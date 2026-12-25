// app/diary/api.ts - every call to the diary backend

const BASE = process.env.NEXT_PUBLIC_HOST ?? "";

/** x, y, x, y, ... in tenths of a paper unit; w in paper units */
export type Stroke = { c: string; w: number; p: number[] };
/** position and size in paper units, r in degrees */
export type Sticker = { image: string; x: number; y: number; w: number; h: number; r: number };

/** A text box that can be moved. s = font size; line = sits on the ruled lines */
export type TextBox = {
  id: string; x: number; y: number; w: number; r: number; s: number; c: string; line: boolean; t: string;
};

export type Page = {
  id: string;
  date: string; // 2026-12-25
  position: number;
  ruled: boolean;
  text: string;
  strokes: Stroke[];
  stickers: Sticker[];
  texts: TextBox[];
  rev: string | null; // null = not on the server yet
};

export type Found = { id: string; date: string; snippet: string };
export type SearchQuery = { q: string; from: string; to: string; has: string };

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number, // 0 = no connection
    public body?: unknown,
  ) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;
function refreshAccess(): Promise<boolean> {
  const refresh = localStorage.getItem("refresh");
  if (!refresh) return Promise.resolve(false);
  refreshing ??= fetch(`${BASE}/api/jwt/refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d?.access) localStorage.setItem("access", d.access);
      return !!d?.access;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** The first readable message in a Django REST error. */
function firstMessage(body: unknown): string {
  if (typeof body === "string") return body;
  if (Array.isArray(body)) return body.map(firstMessage).find(Boolean) ?? "";
  if (body && typeof body === "object") return firstMessage(Object.values(body));
  return "";
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const send = () => {
    const headers: Record<string, string> = {};
    const access = localStorage.getItem("access");
    if (access) headers.Authorization = `Bearer ${access}`;
    if (typeof init.body === "string") headers["Content-Type"] = "application/json";
    return fetch(`${BASE}/api/diary${path}`, { ...init, headers });
  };
  let res: Response;
  try {
    res = await send();
    if (res.status === 401 && (await refreshAccess())) res = await send();
  } catch {
    throw new ApiError("Can't reach the server.", 0);
  }
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    const message =
      res.status === 401
        ? "You are signed out. Sign in again to go on."
        : res.status === 413
          ? "The server refused this because it is too large."
          : firstMessage(body) || `The server answered with an error (${res.status}).`;
    throw new ApiError(message, res.status, body);
  }
  return res;
}

const json = async <T>(path: string, init?: RequestInit): Promise<T> => (await request(path, init)).json();

export const getDay = (date: string) =>
  json<{ user: number; can_manage: boolean; pages: Page[] }>(`/pages/?date=${date}`);

export const getMonth = (month: string) => json<Record<string, number>>(`/days/?month=${month}`);

export const putPage = (page: Page, rev: string) =>
  json<{ rev: string }>(`/pages/${page.id}/`, {
    method: "PUT",
    body: JSON.stringify({ ...page, rev, base_rev: page.rev }),
  });

export const deletePage = (id: string) => request(`/pages/${id}/`, { method: "DELETE" });

export const search = (query: SearchQuery, offset: number, signal: AbortSignal) =>
  json<{ results: Found[]; more: boolean }>(
    `/search/?${new URLSearchParams({ ...query, offset: String(offset) })}`,
    { signal },
  );

// ── access settings (owner only) ────────────────────────────────────────────
type Person = { name: string; email: string };
export type Grant = {
  id: number;
  kind: "person" | "organisation" | "project";
  target: number; // id of that person, organisation or project
  name: string;
  detail: string;
  include_clients: boolean;
  people: Person[];
};
export type AccessState = {
  owner: string;
  grants: Grant[];
  organisations: { id: number; name: string }[];
  projects: { id: number; name: string; organisation: string }[];
  people: Person[];
};

export const getAccess = () => json<AccessState>("/access/");
export const addGrant = (body: { kind: string; email?: string; id?: number }) =>
  json<AccessState>("/access/", { method: "POST", body: JSON.stringify(body) });
export const setClients = (id: number, include_clients: boolean) =>
  json<AccessState>(`/access/${id}/`, { method: "PATCH", body: JSON.stringify({ include_clients }) });
export const removeGrant = (id: number) => json<AccessState>(`/access/${id}/`, { method: "DELETE" });

export async function getImage(id: string): Promise<Blob> {
  return (await request(`/images/${id}/`)).blob();
}

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.85));

/** Makes the photo small on the device, uploads it, and returns its id and proportions. */
export async function uploadImage(file: File): Promise<{ id: string; ratio: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new ApiError("This picture can't be opened. Try a JPG or PNG.", 400);
    });
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // PNG and WebP may be cut-outs, so try to keep the see-through parts
    let blob = /png|webp/.test(file.type) ? await toBlob(canvas, "image/png") : null;
    if (!blob || blob.size > 900_000) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      blob = await toBlob(canvas, "image/jpeg");
    }
    if (!blob) throw new ApiError("This picture can't be opened. Try a JPG or PNG.", 400);

    const form = new FormData();
    form.append("image", blob, blob.type === "image/png" ? "picture.png" : "picture.jpg");
    const { id } = await json<{ id: string }>("/images/", { method: "POST", body: form });
    return { id, ratio: canvas.height / canvas.width };
  } finally {
    URL.revokeObjectURL(url);
  }
}
