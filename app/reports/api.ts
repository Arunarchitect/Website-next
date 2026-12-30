import type { ReportImage, Section } from "./[id]/ReportJsonTool";

const BASE = process.env.NEXT_PUBLIC_HOST;

/** Alignment of paragraphs on the report page, in the editor and in the PDF. */
export type TextAlign = "left" | "both" | "right";

export type Report = {
  id: number;
  title: string;
  organisation: number;
  organisation_name: string;
  project: number | null;
  project_name: string | null;
  /** clients see the shared report under this deliverable; missing on an older API */
  deliverable?: number | null;
  created_at: string;
  updated_at: string;
  shared_with_clients: boolean;
  text_align?: TextAlign; // missing on an API older than this field
  guest_token?: string | null; // only sent to people who can manage the report
  // missing on an API older than these fields: treat as allowed, the server still checks
  can_edit?: boolean; // admin, manager, member or owner
  can_manage?: boolean; // admin, manager or owner: delete, share with clients
  sections: Section[];
  images: ReportImage[];
};

export type ExportFormat = "html" | "pdf" | "docx";

function getToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("access") ?? "";
}

export function apiFetch(path: string, init: RequestInit = {}) {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
    Authorization: `Bearer ${getToken()}`,
  };
  // JSON by default; for FormData the browser must set the multipart boundary itself
  if (!(init.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  return fetch(`${BASE}/api/reports${path}`, { ...init, headers });
}

/** Render the report at an API path (`/docs/3`) and download it, named after its title. Throws on failure. */
export async function downloadReport(path: string, title: string, fmt: ExportFormat) {
  const res = await apiFetch(`${path}/export/?format=${fmt}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(String(err.error ?? res.status));
  }
  const name = title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "report";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.${fmt}`;
  a.click();
  URL.revokeObjectURL(url);
}

export { BASE as API };
