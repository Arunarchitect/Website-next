// Approval of a member's monthly hours (Django: project/month_approval.py)
import { openBlob } from "@/app/bills/billsApi";
import { mapWorklog, type MemberReport } from "@/app/new/manager_api";

const BASE = process.env.NEXT_PUBLIC_HOST;

export interface MonthApproval {
  id: number;
  organisation_id: number;
  organisation_name: string;
  member_id: number;
  member_name: string;
  /** "2026-11" */
  month: string;
  status: "pending" | "approved" | "returned";
  note: string;
  requested_at: string;
  reviewed_by_name: string;
  reviewed_at: string | null;
  reason: string;
  payable: number | null;
  has_pdf: boolean;
  /** approved, but the hours or expenses were changed afterwards */
  changed: boolean;
  /** the member asked to change an approved month */
  revision_reason: string;
  /** the signer hasn't answered yet */
  revision_waiting: boolean;
  /** why the signer kept it as it is */
  revision_reply: string;
}
export interface AnsweredApproval extends MonthApproval {
  /** I signed it, so I may delete it */
  can_delete: boolean;
}
export interface WaitingApproval extends MonthApproval {
  hourly_rate: number;
  totals: { minutes: number; salary: number; pending_expenses: number; payable: number };
}
export interface MyApprovals {
  requests: MonthApproval[];
  can_ask: boolean;
}

async function call<T>(path: string, body?: object | FormData, method = body ? "POST" : "GET"): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${localStorage.getItem("access") ?? ""}` };
  if (body && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}/api/v2/${path}`, {
    method,
    headers,
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? `Something went wrong (${res.status}).`);
  return data;
}

export const fetchMyApprovals = (month: string) => call<MyApprovals>(`hour/approvals/?month=${month}`);
export const askApproval = (month: string, note: string) => call<MyApprovals>("hour/approvals/", { month, note });
/** Withdraw a request that isn't approved. */
export const withdraw = (id: number) => call<unknown>(`hour/approvals/${id}/`, undefined, "DELETE");
export const askRevision = (id: number, reason: string) => call<MonthApproval>(`hour/approvals/${id}/revise/`, { reason });
export const downloadSigned = (a: MonthApproval) =>
  openBlob(`/api/v2/hour/approvals/${a.id}/download/`, `${a.member_name.replace(/\W+/g, "_")}_${a.month}_signed.pdf`);

export const fetchApprovalQueue = () =>
  call<{ waiting: WaitingApproval[]; revisions?: AnsweredApproval[]; answered: AnsweredApproval[] }>("manager/approvals/");
export const fetchApprovalReport = (id: number) =>
  call<MemberReport>(`manager/approvals/${id}/report/`).then((r) => ({ ...r, logs: r.logs.map(mapWorklog) as MemberReport["logs"] }));
export const sendBack = (id: number, reason: string) =>
  call<MonthApproval>(`manager/approvals/${id}/review/`, { action: "return", reason });
/** Signer only: delete an approved month, so it can be corrected and sent again. */
export const deleteSigned = (id: number) => call<unknown>(`manager/approvals/${id}/`, undefined, "DELETE");
/** Signer only: refuse the revision. */
export const keepSigned = (id: number, reply: string) => call<MonthApproval>(`manager/approvals/${id}/keep/`, { reply });
export function approve(id: number, version: string, rate: number, pdf: Blob) {
  const form = new FormData();
  form.set("action", "approve");
  form.set("version", version);
  form.set("hourly_rate", String(rate));
  form.set("pdf", pdf, "signed.pdf");
  return call<MonthApproval>(`manager/approvals/${id}/review/`, form);
}

/** "2026-11" -> "November 2026" */
export const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
export const dayName = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
export const rupees = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
