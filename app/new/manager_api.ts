/* eslint-disable @typescript-eslint/no-explicit-any */
// manager_api.ts
import type { MyExpenseRow } from "./myExpenseApi";

const BASE = process.env.NEXT_PUBLIC_HOST;

function getToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("access") ?? "";
}
function authHeaders() {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${getToken()}`,
  };
}
function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function currentWeekRange() {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const mon = new Date(now);
  mon.setDate(now.getDate() + diff);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { from: fmt(mon), to: fmt(sun) };
}

export interface MemberWorkLogEntry {
  id: number;
  organisation_id: number;
  organisation_name: string;
  project_id: number;
  project_name: string;
  deliverable: number;
  deliverable_name: string;
  employee_name: string;
  start_time: string;
  start_time_fmt: string;
  start_date_fmt: string;
  end_time: string | null;
  end_time_fmt: string | null;
  end_date_fmt: string | null;
  remarks: string | null;
  finalised: boolean;
}

export interface WorkLogPage {
  count: number;
  page: number;
  pages: number;
  total_minutes: number;
  results: MemberWorkLogEntry[];
}

export interface MemberOption {
  id: number;
  name: string;
}

export interface AssignmentEntry {
  id: number;
  name: string;
  deliverable_id: number;
  deliverable_name: string;
  project_id: number;
  project_name: string;
  organisation_id: number;
  organisation_name: string;
  assigned_to_id: number;
  assigned_to_name: string;
  assigned_by_id: number;
  assigned_by_name: string;
  start_date: string | null;
  due_date: string | null;
  initial_due_date: string | null;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  rejection_reason: string | null;
  rejection_count: number;
}

export interface MetaData {
  organisations: { id: number; name: string }[];
  projects: { id: number; name: string; organisation_id: number }[];
  members: MemberOption[];
}

export interface DeliverableOption {
  id: number;
  name: string;
  status: string;
  project_id: number;
  organisation_id: number;
  project_name: string;
  org_name: string;
  stage: string;
  stage_display: string;
  /** our own work, not agreed with the client */
  is_internal: boolean;
  /** internal work: the client deliverable it supports, if any */
  supports_name?: string | null;
}

export async function reviewAssignment(
  id: number,
  action: "approve" | "reject",
  reason?: string,
): Promise<AssignmentEntry> {
  const res = await fetch(`${BASE}/api/v2/manager/assignments/${id}/review/`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify({ action, reason: reason ?? "" }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error ?? `Review failed: ${res.status}`);
  }
  return res.json();
}

export function mapWorklog(w: any): MemberWorkLogEntry {
  const st = w.start_time ? new Date(w.start_time) : null;
  const et = w.end_time ? new Date(w.end_time) : null;
  return {
    ...w,
    deliverable: w.deliverable_id,
    start_time_fmt: st ? `${pad(st.getHours())}:${pad(st.getMinutes())}` : "",
    start_date_fmt: st
      ? `${st.getFullYear()}-${pad(st.getMonth() + 1)}-${pad(st.getDate())}`
      : "",
    end_time_fmt: et ? `${pad(et.getHours())}:${pad(et.getMinutes())}` : null,
    end_date_fmt: et
      ? `${et.getFullYear()}-${pad(et.getMonth() + 1)}-${pad(et.getDate())}`
      : null,
  };
}

export async function fetchMeta(): Promise<MetaData> {
  const res = await fetch(`${BASE}/api/v2/hour/meta/`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`Meta failed: ${res.status}`);
  return res.json();
}

export async function fetchDeliverablesByProject(
  projectId?: number,
): Promise<DeliverableOption[]> {
  const url = new URL(`${BASE}/api/v2/hour/deliverables/`);
  if (projectId) url.searchParams.set("project_id", String(projectId));
  const res = await fetch(url.toString(), { headers: authHeaders() });
  if (!res.ok) throw new Error(`Deliverables failed: ${res.status}`);
  return (await res.json()).map((d: any) => ({
    id: d.id,
    name: d.name,
    status: d.status,
    project_id: d.project_id,
    organisation_id: d.organisation_id,
    stage: d.stage,
    stage_display: d.stage_display ?? `Stage ${d.stage}`,
    is_internal: d.is_internal ?? false,
    supports_name: d.supports_name ?? null,
    project_name: d.project_name ?? "",
    org_name: d.org_name ?? "",
  }));
}

export async function fetchMemberWorkLogs(params: {
  member_id?: number;
  org_id?: number;
  project_id?: number;
  deliverable_id?: number;
  from?: string;
  to?: string;
  page?: number;
}): Promise<WorkLogPage> {
  const url = new URL(`${BASE}/api/v2/manager/worklogs/`);
  if (params.member_id)      url.searchParams.set("member_id",      String(params.member_id));
  if (params.org_id)         url.searchParams.set("org_id",         String(params.org_id));
  if (params.project_id)     url.searchParams.set("project_id",     String(params.project_id));
  if (params.deliverable_id) url.searchParams.set("deliverable_id", String(params.deliverable_id));
  if (params.from)           url.searchParams.set("from",           params.from);
  if (params.to)             url.searchParams.set("to",             params.to);
  if (params.page)           url.searchParams.set("page",           String(params.page));
  const res = await fetch(url.toString(), { headers: authHeaders() });
  if (!res.ok) throw new Error(`Worklogs failed: ${res.status}`);
  const data = await res.json();
  return {
    count:         data.count,
    page:          data.page,
    pages:         data.pages,
    total_minutes: data.total_minutes ?? 0,
    results:       data.results.map(mapWorklog),
  };
}

export interface ReportMember {
  id: number;
  name: string;
  is_me: boolean;
}

export interface MemberReport {
  member: ReportMember;
  /** changes when the hours, expenses or rate change */
  version: string;
  hourly_rate: number;
  logs: (MemberWorkLogEntry & { billing_type: string })[];
  expenses: MyExpenseRow[];
}

async function getMemberReport(query = "") {
  const res = await fetch(`${BASE}/api/v2/manager/member-report/${query}`, { headers: authHeaders() });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.detail ?? `Report failed: ${res.status}`);
  }
  return res.json();
}

/** People whose monthly report I may download: empty unless I'm an admin. */
export async function fetchReportMembers(): Promise<ReportMember[]> {
  return (await getMemberReport()).members;
}

/** One person's hours, hourly rate and expenses for a period. */
export async function fetchMemberReport(id: number, from: string, to: string): Promise<MemberReport> {
  const data = await getMemberReport(`?${new URLSearchParams({ member_id: String(id), from, to })}`);
  return { ...data, logs: data.logs.map(mapWorklog) };
}

/**
 * Fetch the distinct dates (YYYY-MM-DD) that have worklogs matching the given
 * filters. Hits the dedicated lightweight dates endpoint so we get the FULL
 * picture for the calendar regardless of which page of results is displayed.
 *
 * Backend endpoint required:
 *   GET /api/v2/manager/worklogs/dates/
 *   Query params: from, to, member_id, org_id, project_id, deliverable_id
 *   Returns: string[]  e.g. ["2025-04-01", "2025-04-03", ...]
 *
 * Add to new_worklog_views.py:
 * ---
 * class ManagerWorkLogDatesView(APIView):
 *     permission_classes = [IsAuthenticated]
 *
 *     def get(self, request):
 *         my_org_ids = OrganisationMembership.objects.filter(
 *             user=request.user
 *         ).values_list('organisation_id', flat=True)
 *
 *         member_id      = request.query_params.get('member_id')
 *         date_from      = request.query_params.get('from')
 *         date_to        = request.query_params.get('to')
 *         org_id         = request.query_params.get('org_id')
 *         project_id     = request.query_params.get('project_id')
 *         deliverable_id = request.query_params.get('deliverable_id')
 *
 *         if member_id:
 *             qs = WorkLog.objects.filter(employee_id=member_id, finalised=True)
 *         else:
 *             qs = WorkLog.objects.filter(
 *                 employee__organisation_memberships__organisation_id__in=my_org_ids,
 *                 finalised=True,
 *             ).distinct()
 *
 *         if org_id:
 *             qs = qs.filter(deliverable__project__organisation_id=org_id)
 *         if project_id:
 *             qs = qs.filter(deliverable__project_id=project_id)
 *         if deliverable_id:
 *             qs = qs.filter(deliverable_id=deliverable_id)
 *         if date_from:
 *             qs = qs.filter(start_time__date__gte=date_from)
 *         if date_to:
 *             qs = qs.filter(start_time__date__lte=date_to)
 *
 *         from django.db.models.functions import TruncDate, Coalesce
 *         dates = (
 *             qs.annotate(wdate=TruncDate(Coalesce('end_time', 'start_time')))
 *               .values_list('wdate', flat=True)
 *               .distinct()
 *               .order_by('wdate')
 *         )
 *         return Response([d.isoformat() for d in dates if d])
 * ---
 * Add to v2_urlpatterns:
 *   path('manager/worklogs/dates/', ManagerWorkLogDatesView.as_view(), name='v2-manager-worklog-dates'),
 */
export async function fetchManagerWorkLogDates(params: {
  from?: string;
  to?: string;
  member_id?: number;
  org_id?: number;
  project_id?: number;
  deliverable_id?: number;
}): Promise<string[]> {
  const url = new URL(`${BASE}/api/v2/manager/worklogs/dates/`);
  if (params.from)           url.searchParams.set("from",           params.from);
  if (params.to)             url.searchParams.set("to",             params.to);
  if (params.member_id)      url.searchParams.set("member_id",      String(params.member_id));
  if (params.org_id)         url.searchParams.set("org_id",         String(params.org_id));
  if (params.project_id)     url.searchParams.set("project_id",     String(params.project_id));
  if (params.deliverable_id) url.searchParams.set("deliverable_id", String(params.deliverable_id));
  const res = await fetch(url.toString(), { headers: authHeaders() });
  if (!res.ok) throw new Error(`Fetch manager worklog dates failed: ${res.status}`);
  return res.json();
}

export async function fetchAssignments(
  memberId?: number,
): Promise<AssignmentEntry[]> {
  const url = new URL(`${BASE}/api/v2/manager/assignments/`);
  if (memberId) url.searchParams.set("member_id", String(memberId));
  const res = await fetch(url.toString(), { headers: authHeaders() });
  if (!res.ok) throw new Error(`Assignments failed: ${res.status}`);
  return res.json();
}

export async function createAssignment(payload: {
  name: string;
  deliverable: number;
  assigned_to: number;
  start_date?: string;
  due_date?: string;
}): Promise<AssignmentEntry> {
  const res = await fetch(`${BASE}/api/v2/manager/assignments/`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error ?? `Create failed: ${res.status}`);
  }
  return res.json();
}

export async function editAssignment(
  id: number,
  payload: {
    name?: string;
    deliverable?: number;
    assigned_to?: number;
    start_date?: string | null;
    due_date?: string | null;
  },
): Promise<AssignmentEntry> {
  const res = await fetch(`${BASE}/api/v2/manager/assignments/${id}/`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error ?? `Edit failed: ${res.status}`);
  }
  return res.json();
}

export async function deleteAssignment(id: number): Promise<void> {
  const res = await fetch(`${BASE}/api/v2/manager/assignments/${id}/`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
}


export async function createDeliverable(payload: {
  project: number;
  name: string;
  stage: string;
  remarks?: string;
  is_internal?: boolean;
}): Promise<DeliverableOption> {
  const res = await fetch(`${BASE}/api/v2/manager/deliverables/`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error ?? `Create deliverable failed: ${res.status}`);
  }
  const d = await res.json();
  return {
    id: d.id,
    name: d.name,
    status: d.status,
    project_id: d.project_id,
    organisation_id: d.organisation_id,
    stage: d.stage,
    stage_display: d.stage_display ?? `Stage ${d.stage}`,
    is_internal: d.is_internal ?? false,
    supports_name: d.supports_name ?? null,
    project_name: d.project_name ?? "",
    org_name: d.org_name ?? "",
  };
}

function mapDeliverable(d: any): DeliverableOption {
  return {
    id: d.id,
    name: d.name,
    status: d.status,
    project_id: d.project_id,
    organisation_id: d.organisation_id,
    stage: d.stage,
    stage_display: d.stage_display ?? `Stage ${d.stage}`,
    is_internal: d.is_internal ?? false,
    supports_name: d.supports_name ?? null,
    project_name: d.project_name ?? "",
    org_name: d.org_name ?? "",
  };
}

async function errMsg(res: Response, fallback: string): Promise<string> {
  const d = await res.json().catch(() => ({}));
  return d.error ?? d.detail ?? `${fallback}: ${res.status}`;
}

export async function bulkCreateDeliverables(
  project: number,
  items: { name: string; stage: string; is_internal?: boolean }[],
): Promise<{ created: DeliverableOption[]; skipped: { name: string; reason: string }[] }> {
  const res = await fetch(`${BASE}/api/v2/manager/deliverables/bulk/`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ project, items }),
  });
  if (!res.ok) throw new Error(await errMsg(res, "Bulk create failed"));
  const d = await res.json();
  return { created: d.created.map(mapDeliverable), skipped: d.skipped };
}

export interface DeliverableRowData {
  id: number;
  name: string;
  stage: string;
  status: string;
  is_internal: boolean;
  supports: number | null;
  end_date: string | null;
  is_completed: boolean;
  hours: number;
}

export type DeliverableChange = Partial<
  Pick<DeliverableRowData, "name" | "stage" | "is_internal" | "supports" | "end_date" | "is_completed">
>;

/** Nothing was saved; `errors` says which rows are wrong ("new-0" = first new row). */
export class DeliverableBatchError extends Error {
  constructor(
    message: string,
    public errors: { row: number | string; field: string; message: string }[],
  ) {
    super(message);
    Object.setPrototypeOf(this, DeliverableBatchError.prototype);
  }
}

export async function fetchDeliverableRows(projectId: number): Promise<DeliverableRowData[]> {
  const res = await fetch(`${BASE}/api/v2/manager/deliverables/batch/?project=${projectId}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(await errMsg(res, "Deliverables failed"));
  return (await res.json()).rows;
}

export async function saveDeliverableBatch(
  project: number,
  updates: ({ id: number } & DeliverableChange)[],
  creates: DeliverableChange[],
): Promise<{ updated: number; created: number; rows: DeliverableRowData[] }> {
  const res = await fetch(`${BASE}/api/v2/manager/deliverables/batch/`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ project, updates, creates }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new DeliverableBatchError(d.error ?? `Save failed: ${res.status}`, d.errors ?? []);
  }
  return res.json();
}

/** Change one deliverable: any of name, stage, type, link, due date, completed. */
export async function updateDeliverable(
  id: number,
  payload: DeliverableChange,
): Promise<DeliverableOption> {
  const res = await fetch(`${BASE}/api/v2/manager/deliverables/${id}/`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await errMsg(res, "Update failed"));
  return mapDeliverable(await res.json());
}

export async function mergeDeliverables(payload: {
  target: number;
  sources: number[];
  name?: string;
}): Promise<{ deliverable: DeliverableOption; merged: number; worklogs: number; assignments: number }> {
  const res = await fetch(`${BASE}/api/v2/manager/deliverables/merge/`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await errMsg(res, "Merge failed"));
  const d = await res.json();
  return { ...d, deliverable: mapDeliverable(d.deliverable) };
}