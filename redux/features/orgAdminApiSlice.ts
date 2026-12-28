import { apiSlice } from "@/redux/services/apiSlice";

export type OrgRole = "admin" | "manager" | "member" | "client";
export type InviteRole = Exclude<OrgRole, "admin">;

export interface ManagedProject {
  id: number;
  name: string;
  client_name: string;
  is_completed: boolean;
}

export interface ManagedOrganisation {
  id: number;
  name: string;
  projects: ManagedProject[];
}

export interface OrgMember {
  id: number;
  user: {
    id: number;
    email: string;
    first_name: string;
    last_name: string;
    /** false until the person has confirmed their email */
    is_active: boolean;
  };
  role: OrgRole;
  project: number | null;
  project_name: string | null;
}

export interface OrgInvite {
  id: number;
  code: string;
  status: "active" | "used" | "expired" | "cancelled";
  role: InviteRole;
  project: number | null;
  project_name: string | null;
  label: string;
  email: string;
  max_uses: number;
  used_count: number;
  expires_at: string | null;
  created_at: string;
  joined: { email: string; joined_at: string }[];
}

export interface NewInvite {
  orgId: number;
  role: InviteRole;
  project: number | null;
  label: string;
  email: string;
  max_uses: number;
  expires_in_days: number | null;
}

/** What someone holding the link may see. */
export interface InviteInfo {
  code: string;
  organisation: string;
  project: string | null;
  role: InviteRole;
  role_label: string;
  email: string;
}

export const inviteLink = (code: string) =>
  `${window.location.origin}/auth/register?invite=${encodeURIComponent(code)}`;

/** Turns any API error into one sentence for the user. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null) {
    const { status, data } = error as { status?: unknown; data?: unknown };
    if (status === "FETCH_ERROR") return "Can't reach the server. Check your connection and try again.";
    const detail = (data as { detail?: unknown } | undefined)?.detail;
    if (typeof detail === "string") return detail;
  }
  return fallback;
}

export const orgAdminApiSlice = apiSlice
  .enhanceEndpoints({ addTagTypes: ["OrgAdminMembers", "OrgAdminInvites"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      getManagedOrganisations: builder.query<ManagedOrganisation[], void>({
        query: () => "/org-admin/",
      }),

      getOrgMembers: builder.query<OrgMember[], number>({
        query: (orgId) => `/org-admin/${orgId}/members/`,
        providesTags: ["OrgAdminMembers"],
      }),
      addOrgMember: builder.mutation<
        OrgMember,
        { orgId: number; email: string; role: OrgRole; project: number | null }
      >({
        query: ({ orgId, ...body }) => ({ url: `/org-admin/${orgId}/members/`, method: "POST", body }),
        invalidatesTags: ["OrgAdminMembers", "Memberships", "OrganisationMembers"],
      }),
      updateOrgMember: builder.mutation<OrgMember, { id: number; role: OrgRole }>({
        query: ({ id, ...body }) => ({ url: `/org-admin/members/${id}/`, method: "PATCH", body }),
        invalidatesTags: ["OrgAdminMembers", "Memberships", "OrganisationMembers"],
      }),
      removeOrgMember: builder.mutation<void, number>({
        query: (id) => ({ url: `/org-admin/members/${id}/`, method: "DELETE" }),
        invalidatesTags: ["OrgAdminMembers", "Memberships", "OrganisationMembers"],
      }),

      getOrgInvites: builder.query<OrgInvite[], number>({
        query: (orgId) => `/org-admin/${orgId}/invites/`,
        providesTags: ["OrgAdminInvites"],
      }),
      createOrgInvite: builder.mutation<OrgInvite, NewInvite>({
        query: ({ orgId, ...body }) => ({ url: `/org-admin/${orgId}/invites/`, method: "POST", body }),
        invalidatesTags: ["OrgAdminInvites"],
      }),
      cancelOrgInvite: builder.mutation<void, number>({
        query: (id) => ({ url: `/org-admin/invites/${id}/`, method: "DELETE" }),
        invalidatesTags: ["OrgAdminInvites"],
      }),

      getInvite: builder.query<InviteInfo, string>({
        query: (code) => `/invites/${encodeURIComponent(code)}/`,
      }),
      acceptInvite: builder.mutation<InviteInfo & { joined: boolean }, string>({
        query: (code) => ({ url: `/invites/${encodeURIComponent(code)}/accept/`, method: "POST" }),
        invalidatesTags: ["Memberships", "Organisation", "OrgAdminMembers", "OrgAdminInvites"],
      }),
    }),
  });

export const {
  useGetManagedOrganisationsQuery,
  useGetOrgMembersQuery,
  useAddOrgMemberMutation,
  useUpdateOrgMemberMutation,
  useRemoveOrgMemberMutation,
  useGetOrgInvitesQuery,
  useCreateOrgInviteMutation,
  useCancelOrgInviteMutation,
  useGetInviteQuery,
  useAcceptInviteMutation,
} = orgAdminApiSlice;
