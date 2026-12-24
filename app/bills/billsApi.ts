// app/bills/billsApi.ts
// All backend calls for the bills UI live here.

const BASE =
  typeof window !== "undefined" ? (process.env.NEXT_PUBLIC_HOST ?? "") : "";

// ── Auth ────────────────────────────────────────────────────────────────────
function token() {
  if (typeof window === "undefined") return "";
  return (
    localStorage.getItem("access") ||
    localStorage.getItem("access_token") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("access") ||
    ""
  );
}
function hdr(json = true): Record<string, string> {
  const t = token();
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(t ? { Authorization: `Bearer ${t}` } : {}),
  };
}

let refreshing: Promise<string | null> | null = null;
function refreshAccess(): Promise<string | null> {
  const r =
    typeof window !== "undefined" ? localStorage.getItem("refresh") : null;
  if (!r) return Promise.resolve(null);
  refreshing ??= fetch(`${BASE}/api/jwt/refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh: r }),
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((d) => {
      if (d?.access) {
        localStorage.setItem("access", d.access);
        return d.access as string;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

// fetch with the bearer token; on a 401 it refreshes the token once and retries
async function authFetch(
  path: string,
  init: RequestInit = {},
  json = true,
): Promise<Response> {
  const send = () =>
    fetch(`${BASE}${path}`, {
      ...init,
      headers: { ...hdr(json), ...(init.headers ?? {}) },
    });
  let res = await send();
  if (res.status === 401 && (await refreshAccess())) res = await send();
  return res;
}

async function fail(res: Response): Promise<never> {
  const err: Record<string, unknown> = await res.json().catch(() => ({}));
  const detail =
    (err.detail as string | undefined) ??
    Object.entries(err)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
      .join(" · ");
  throw new Error(detail || `HTTP ${res.status}`);
}
export async function call<T>(
  path: string,
  init: RequestInit = {},
  json = true,
): Promise<T> {
  const res = await authFetch(path, init, json);
  if (!res.ok) return fail(res);
  if (res.status === 204) return undefined as T;
  return res.json();
}
// DRF may return a plain list or a paginated {results: []}
export const list = <T>(d: T[] | { results: T[] }): T[] =>
  Array.isArray(d) ? d : (d.results ?? []);

async function blob(path: string): Promise<Blob> {
  const res = await authFetch(path, {}, false);
  if (!res.ok) return fail(res);
  return res.blob();
}
export async function openBlob(path: string, filename?: string) {
  const b = await blob(path);
  const url = URL.createObjectURL(b);
  if (filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  } else {
    window.open(url, "_blank");
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ── Types ───────────────────────────────────────────────────────────────────
export interface Project {
  id: number;
  name: string;
}
export interface Instalment {
  id: number;
  fee_calculation?: number;
  stage_name_snapshot?: string;
  stage_name?: string;
  name?: string;
  label?: string; // whichever the serializer sends
  amount: string | number;
  invoiced_amount?: string | number;
  paid_amount?: string | number;
  status?: string;
  due_date?: string | null;
}
export interface FeeCalc {
  id: number;
  name?: string;
  currency?: string;
  instalments: Instalment[];
}
export interface BillPayment {
  id: number;
  amount: string | number;
  paid_on: string; // YYYY-MM-DD
  method: string;
  reference: string;
  remarks?: string | null;
}
export interface Bill {
  id: number;
  number?: string;
  bill_number?: string;
  instalment: number | null;
  amount: string | number;
  status: string; // draft | issued | cancelled
  payment_status?: string; // unpaid | partial | paid
  paid_amount?: string | number;
  balance?: string | number;
  visible_to_client?: boolean;
  issue_date?: string | null;
  currency?: string;
  payments?: BillPayment[];
  organisation?: number;
  template?: number | null;
  template_name?: string | null;
  source?: string; // generated | uploaded
  project_name?: string;
  stage_name?: string;
  bill_date?: string;
  // signature
  signatory?: number | null;
  signatory_name?: string;
  is_signed?: boolean;
  signer_name?: string;
  signed_at?: string | null;
  can_sign?: boolean;
  can_unsign?: boolean;
  can_manage?: boolean;
  kind?: "stage" | "lumpsum";
  title?: string;
  items?: BillItem[];
  /** true = counts toward a fee stage; false = extra, over and above the fee */
  adjusts_fee?: boolean;
  has_seal?: boolean;
  template_has_seal_box?: boolean;
  /** part counted toward the fee stage / part over and above the fee */
  fee_amount?: string | number;
  extra_amount?: string | number;
  /** lump-sum: items' total before discount, discount %, discount amount */
  gross_amount?: string | number;
  discount_percentage?: string | number;
  discount_amount?: string | number;
  /** printed note (template's id="note" box): own text, or auto when empty + auto_note */
  print_note?: string;
  auto_note?: boolean;
  note_text?: string;
  template_has_note_box?: boolean;
  /** heading above the items: own text, or (when empty) the template's default_heading */
  heading?: string;
  default_heading?: string;
  /** printed as "Mr. <client name>", with the address under it */
  client_name?: string;
  client_salutation?: string;
  client_address?: string;
  template_has_heading_box?: boolean;
  template_has_client_box?: boolean;
}
/** heading and client details printed on a bill */
export interface BillDetails {
  heading?: string;
  client_salutation?: string;
  client_address?: string;
}
export interface Signatory {
  id: number;
  name: string;
  email: string;
  has_signature: boolean;
}
/** one of my signatures or seals */
export interface SignatureAsset {
  id: number;
  name: string;
  role: "signature" | "seal";
  kind: "svg" | "png";
  data_uri: string;
  has_transparency: boolean;
  is_default: boolean;
  updated_at: string;
}
export interface BillItem {
  id?: number;
  order?: number;
  description: string;
  quantity: string | number;
  unit: string;
  rate: string | number;
  amount?: string | number;
  /** counts toward the bill's fee stage (else extra) */
  adjust_fee?: boolean;
}
export interface BillTemplate {
  id: number;
  name: string;
  is_active?: boolean;
  has_signature_box?: boolean;
  has_seal_box?: boolean;
  has_items_box?: boolean;
  has_note_box?: boolean;
  has_heading_box?: boolean;
  has_client_box?: boolean;
}
export interface Member {
  id: number;
  role: string;
  user_email?: string;
  email?: string;
  user?: { email?: string; username?: string } | number;
  project?: number | null;
  project_name?: string | null;
}
export interface MyBill extends Bill {
  project_name?: string;
}

// ── Projects & fee calculations ────────────────────────────────────────────
export const fetchOrgProjects = (orgId: number) =>
  call<Project[] | { results: Project[] }>(
    `/api/organisations/${orgId}/projects/`,
  ).then(list);

// Calculations for a project; if the serializer doesn't nest instalments,
// they are loaded from /instalments/ instead.
export async function fetchProjectFeeCalcs(
  projectId: number,
): Promise<FeeCalc[]> {
  const calcs = await call<FeeCalc[] | { results: FeeCalc[] }>(
    `/api/feecalc/project-calculations/?project=${projectId}`,
  ).then(list);
  return Promise.all(
    calcs.map(async (c) => {
      if (c.instalments?.length) return c;
      try {
        const all = await call<Instalment[] | { results: Instalment[] }>(
          `/api/feecalc/instalments/?fee_calculation=${c.id}`,
        ).then(list);
        return {
          ...c,
          instalments: all.filter(
            (i) =>
              i.fee_calculation === undefined || i.fee_calculation === c.id,
          ),
        };
      } catch {
        return { ...c, instalments: c.instalments ?? [] };
      }
    }),
  );
}

// ── Bills ──────────────────────────────────────────────────────────────────
export const fetchBills = (instalmentId: number) =>
  call<Bill[] | { results: Bill[] }>(
    `/api/feecalc/bills/?instalment=${instalmentId}`,
  ).then(list);

export const createBill = (fd: FormData) =>
  call<Bill>(`/api/feecalc/bills/`, { method: "POST", body: fd }, false);
export const issueBill = (id: number) =>
  call<Bill>(`/api/feecalc/bills/${id}/issue/`, { method: "POST" });
export const cancelBill = (id: number) =>
  call<Bill>(`/api/feecalc/bills/${id}/cancel/`, { method: "POST" });
export const deleteBill = (id: number) =>
  call<void>(`/api/feecalc/bills/${id}/`, { method: "DELETE" });
export const recordPayment = (
  id: number,
  body: {
    amount: string;
    paid_on?: string;
    method?: string;
    reference?: string;
    remarks?: string;
  },
) =>
  call<unknown>(`/api/feecalc/bills/${id}/record-payment/`, {
    method: "POST",
    body: JSON.stringify(body),
  });
export const updatePayment = (
  billId: number,
  paymentId: number,
  body: { paid_on?: string; method?: string; reference?: string },
) =>
  call<unknown>(`/api/feecalc/bills/${billId}/payments/${paymentId}/`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
export const renameBill = (id: number, bill_number: string) =>
  call<Bill>(`/api/feecalc/bills/${id}/`, {
    method: "PATCH",
    body: JSON.stringify({ bill_number }),
  });
/** change a draft's printed date (YYYY-MM-DD); the server redraws the PDF */
export const setBillDate = (id: number, bill_date: string) =>
  call<Bill>(`/api/feecalc/bills/${id}/`, {
    method: "PATCH",
    body: JSON.stringify({ bill_date }),
  });
/** change an unsigned draft's heading, salutation and address; the server redraws the PDF */
export const setBillDetails = (id: number, body: BillDetails) =>
  call<Bill>(`/api/feecalc/bills/${id}/`, { method: "PATCH", body: JSON.stringify(body) });
/** re-render the PDF; pass a template id to switch the bill to another template */
export const regenerateBill = (id: number, template?: number) =>
  call<Bill>(`/api/feecalc/bills/${id}/regenerate/`, {
    method: "POST", body: JSON.stringify(template ? { template } : {}),
  });
/** object URL of the bill PDF for an inline preview — revoke it when done */
export const billPdfUrl = async (id: number) =>
  URL.createObjectURL(await blob(`/api/feecalc/bills/${id}/download/?inline=1`));
export const downloadBill = (id: number, name: string) =>
  openBlob(`/api/feecalc/bills/${id}/download/`, `${name}.pdf`);
// ── Signatures ─────────────────────────────────────────────────────────────
export const signBill = (id: number, pick?: { signature?: number | null; seal?: number | null }) =>
  call<Bill>(`/api/feecalc/bills/${id}/sign/`, {
    method: "POST",
    body: JSON.stringify(pick ?? {}),
  });
export const unsignBill = (id: number) =>
  call<Bill>(`/api/feecalc/bills/${id}/unsign/`, { method: "POST" });
export const setSignatory = (id: number, user: number | null) =>
  call<Bill>(`/api/feecalc/bills/${id}/signatory/`, {
    method: "POST",
    body: JSON.stringify({ user }),
  });
export const fetchToSign = () =>
  call<Bill[] | { results: Bill[] }>(`/api/feecalc/bills/to-sign/`).then(list);

const signatoryCache = new Map<number, Promise<Signatory[]>>();
export function fetchSignatories(orgId: number, fresh = false) {
  if (fresh || !signatoryCache.has(orgId)) {
    const p = call<Signatory[]>(
      `/api/feecalc/bills/signatories/?organisation=${orgId}`,
    );
    p.catch(() => signatoryCache.delete(orgId));
    signatoryCache.set(orgId, p);
  }
  return signatoryCache.get(orgId)!;
}

type SigList = { signatures: SignatureAsset[] };
export const fetchMySignatures = () =>
  call<SigList>(`/api/signature/me/`).then((d) => d.signatures ?? []);
export const addMySignature = (file: File, name: string, role: "signature" | "seal", isDefault = false) => {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("name", name);
  fd.append("role", role);
  if (isDefault) fd.append("is_default", "true");
  return call<SigList>(`/api/signature/me/`, { method: "POST", body: fd }, false).then((d) => d.signatures);
};
export const updateMySignature = (id: number, body: { name?: string; role?: "signature" | "seal"; is_default?: boolean }) =>
  call<SigList>(`/api/signature/me/${id}/`, { method: "PATCH", body: JSON.stringify(body) }).then((d) => d.signatures);
export const deleteMySignature = (id: number) =>
  call<SigList>(`/api/signature/me/${id}/`, { method: "DELETE" }).then((d) => d.signatures);

// ── Lump-sum (itemised) bills ──────────────────────────────────────────────
export interface LumpsumBody extends BillDetails {
  project: number;
  title: string;
  /** quantity and rate optional: an amount alone is enough */
  items: { description: string; quantity?: string; unit?: string; rate?: string; amount?: string; adjust_fee?: boolean }[];
  /** fee stage (instalment) id to adjust against, or null = extra */
  adjust_instalment: number | null;
  discount_percentage?: string;
  print_note?: string;
  auto_note?: boolean;
  template: number;
  bill_number?: string;
  bill_date?: string;
  issue?: boolean;
}
export const createLumpsumBill = (body: LumpsumBody) =>
  call<Bill>(`/api/feecalc/bills/`, { method: "POST", body: JSON.stringify({ kind: "lumpsum", ...body }) });
export const updateLumpsumBill = (
  id: number,
  body: { title?: string; items?: LumpsumBody["items"]; adjust_instalment?: number | null; discount_percentage?: string },
) => call<Bill>(`/api/feecalc/bills/${id}/lumpsum/`, { method: "PATCH", body: JSON.stringify(body) });
/** change the note printed on a bill (any bill that isn't cancelled; keeps the signature) */
export const setBillNote = (id: number, body: { print_note?: string; auto_note?: boolean }) =>
  call<Bill>(`/api/feecalc/bills/${id}/note/`, { method: "POST", body: JSON.stringify(body) });
/** move a lump-sum bill to another fee stage (or extra) — also after signing/issuing, until a payment exists */
export const allocateLumpsumBill = (id: number, adjust_instalment: number | null, flags: Record<number, boolean>) =>
  call<Bill>(`/api/feecalc/bills/${id}/allocate/`, { method: "POST", body: JSON.stringify({ adjust_instalment, flags }) });
export const fetchProjectBills = (projectId: number, kind?: "stage" | "lumpsum") =>
  call<Bill[] | { results: Bill[] }>(
    `/api/feecalc/bills/?project=${projectId}${kind ? `&kind=${kind}` : ""}`,
  ).then(list);

export const fetchMyBills = () =>
  call<MyBill[] | { results: MyBill[] }>(`/api/feecalc/my-bills/`).then(list);

// ── Templates ──────────────────────────────────────────────────────────────
export const fetchTemplates = (orgId: number) =>
  call<BillTemplate[] | { results: BillTemplate[] }>(
    `/api/feecalc/bill-templates/?organisation=${orgId}`,
  ).then(list);
export const uploadTemplate = (fd: FormData) => {
  fd.set("is_active", "true");
  return call<BillTemplate>(
    `/api/feecalc/bill-templates/`,
    { method: "POST", body: fd },
    false,
  );
};
export const setTemplateActive = (id: number, is_active: boolean) =>
  call<BillTemplate>(`/api/feecalc/bill-templates/${id}/`, {
    method: "PATCH",
    body: JSON.stringify({ is_active }),
  });
export const deleteTemplate = (id: number) =>
  call<void>(`/api/feecalc/bill-templates/${id}/`, { method: "DELETE" });
export const downloadTemplateSvg = (id: number, name: string) =>
  openBlob(`/api/feecalc/bill-templates/${id}/source/`, `${name.replace(/[^A-Za-z0-9_-]/g, "_") || "template"}.svg`);
export const replaceTemplateSvg = (id: number, file: File) => {
  const fd = new FormData();
  fd.append("svg_file", file);
  return call<BillTemplate>(
    `/api/feecalc/bill-templates/${id}/`,
    { method: "PATCH", body: fd },
    false,
  );
};
export const previewTemplate = (id: number) =>
  openBlob(`/api/feecalc/bill-templates/${id}/preview/`);
export const fetchTokens = () =>
  call<unknown>(`/api/feecalc/bill-templates/tokens/`);

// ── Members (org-wide admins only) ─────────────────────────────────────────
export const fetchMembers = (orgId: number) =>
  call<Member[] | { results: Member[] }>(
    `/api/org-admin/${orgId}/members/`,
  ).then(list);
export const addMember = (
  orgId: number,
  body: { email: string; role: string },
) =>
  call<Member>(`/api/org-admin/${orgId}/members/`, {
    method: "POST",
    body: JSON.stringify(body),
  });
export const updateMember = (
  id: number,
  body: { role?: string; project?: number | null },
) =>
  call<Member>(`/api/org-admin/members/${id}/`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
export const removeMember = (id: number) =>
  call<void>(`/api/org-admin/members/${id}/`, { method: "DELETE" });

// ── Fee templates / compare / reprice ──────────────────────────────────────
export type BillingType = "quantity_rate" | "percentage" | "hourly";
export interface FeeTemplate {
  id: number;
  name: string;
  billing_type: BillingType;
  currency?: string;
  default_rate_per_unit?: string | null;
  default_percentage?: string | null;
  default_hourly_rate?: string | null;
  stage_count?: number;
  total_stage_percentage?: string | number;
}
export interface FeePreview {
  template_id: number;
  template_name: string;
  billing_type: BillingType;
  quantity_unit: string | null;
  rate: string | number;
  currency: string;
  base_fee: string | number;
  discount_percentage: string | number;
  discount_amount: string | number;
  final_fee: string | number;
  stages: {
    order: number;
    stage_name: string;
    fee_percentage: string | number;
    instalment_amount: string | number;
  }[];
}

export const fetchFeeTemplates = (orgId: number) =>
  call<FeeTemplate[] | { results: FeeTemplate[] }>(
    `/api/feecalc/fee-templates/?organisation=${orgId}&active=true`,
  ).then(list);

export const previewFee = (
  templateId: number,
  quantity: string,
  discount: string,
) =>
  call<FeePreview>(
    `/api/feecalc/fee-templates/${templateId}/preview/?quantity=${encodeURIComponent(quantity || "0")}` +
      `&discount_percentage=${encodeURIComponent(discount || "0")}`,
  );

export const repriceFee = (
  calcId: number,
  body: {
    quantity?: string;
    discount_percentage?: string;
    fee_template?: number;
  },
) =>
  call<unknown>(`/api/feecalc/project-calculations/${calcId}/reprice/`, {
    method: "POST",
    body: JSON.stringify(body),
  });
