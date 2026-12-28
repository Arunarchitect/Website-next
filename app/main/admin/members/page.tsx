// app/main/admin/members/page.tsx
// People and invite links of an organisation. The API only answers to
// organisation-wide admins, so everyone else sees a short explanation.
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import RequireAuth from "@/components/utils/RequireAuth";
import {
  apiErrorMessage,
  inviteLink,
  useCancelOrgInviteMutation,
  useGetManagedOrganisationsQuery,
  useGetOrgInvitesQuery,
  useGetOrgMembersQuery,
  useRemoveOrgMemberMutation,
  useUpdateOrgMemberMutation,
  type InviteRole,
  type ManagedOrganisation,
  type OrgInvite,
  type OrgMember,
  type OrgRole,
} from "@/redux/features/orgAdminApiSlice";
import { AddUserDialog, ConfirmDialog, CopyButton, InviteDialog, ROLE_LABEL } from "./dialogs";
import "../styles.css";
import "./members.css";

type Open =
  | { kind: "invite"; email?: string; project?: string; role?: InviteRole }
  | { kind: "add" }
  | { kind: "cancel"; invite: OrgInvite }
  | { kind: "remove"; member: OrgMember }
  | { kind: "promote"; member: OrgMember }
  | null;

const STATUS_LABEL: Record<OrgInvite["status"], string> = {
  active: "Active",
  used: "Used",
  expired: "Expired",
  cancelled: "Cancelled",
};

const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const fullName = (m: OrgMember) => `${m.user.first_name} ${m.user.last_name}`.trim() || m.user.email;

const scope = (m: { project_name: string | null }) => m.project_name ?? "All projects";

/* ---------- invite links ---------- */

function Invites({ orgId, onCancel }: { orgId: number; onCancel: (invite: OrgInvite) => void }) {
  const { data = [], isLoading, error, refetch } = useGetOrgInvitesQuery(orgId);
  const [showOld, setShowOld] = useState(false);
  const active = data.filter((i) => i.status === "active");
  const old = data.filter((i) => i.status !== "active");
  const rows = showOld ? [...active, ...old] : active;

  return (
    <section aria-labelledby="invites-title">
      <div className="mb-section-head">
        <h2 id="invites-title">Invite links</h2>
        {old.length > 0 && (
          <button type="button" className="mb-inline" onClick={() => setShowOld((v) => !v)}>
            {showOld ? "Hide finished links" : `Show finished links (${old.length})`}
          </button>
        )}
      </div>
      {isLoading && <p className="mb-empty">Loading links…</p>}
      {error && (
        <p className="mb-error" role="alert">
          {apiErrorMessage(error, "The links could not be loaded.")}{" "}
          <button type="button" className="mb-inline" onClick={refetch}>
            Try again
          </button>
        </p>
      )}
      {!isLoading && !error && rows.length === 0 && (
        <p className="mb-empty">No open links. Use “Invite client” to make one.</p>
      )}
      <ul className="mb-list">
        {rows.map((i) => (
          <li key={i.id} className={`mb-row${i.status === "active" ? "" : " mb-row-old"}`}>
            <div className="mb-main">
              <strong>{i.label || i.email || i.code}</strong>
              <span>
                {ROLE_LABEL[i.role]} · {scope(i)}
              </span>
              {i.joined.length > 0 && <span>Joined: {i.joined.map((j) => j.email).join(", ")}</span>}
            </div>
            <div className="mb-side">
              <span className="mb-code">{i.code}</span>
              <span>
                {i.status === "active" ? "" : `${STATUS_LABEL[i.status]} · `}
                {i.used_count} of {i.max_uses} used
                {i.status === "active" && ` · ${i.expires_at ? `until ${date(i.expires_at)}` : "no end date"}`}
              </span>
            </div>
            {i.status === "active" && (
              <div className="mb-row-actions">
                <CopyButton text={inviteLink(i.code)} />
                <button type="button" className="mb-btn" onClick={() => onCancel(i)}>
                  Cancel link
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- people ---------- */

function People({
  org,
  onRemove,
  onPromote,
}: {
  org: ManagedOrganisation;
  onRemove: (m: OrgMember) => void;
  onPromote: (m: OrgMember) => void;
}) {
  const { data, isLoading, error, refetch } = useGetOrgMembersQuery(org.id);
  const [update, { isLoading: isSaving, error: saveError }] = useUpdateOrgMemberMutation();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [project, setProject] = useState("");

  // one entry per person, however many projects they are on
  const people = useMemo(() => {
    const byUser = new Map<number, OrgMember[]>();
    for (const m of data ?? []) byUser.set(m.user.id, [...(byUser.get(m.user.id) ?? []), m]);
    return [...byUser.values()];
  }, [data]);

  const q = search.trim().toLowerCase();
  const shown = people.filter(
    (rows) =>
      (!q || `${fullName(rows[0])} ${rows[0].user.email}`.toLowerCase().includes(q)) &&
      rows.some((m) => (!role || m.role === role) && (!project || String(m.project ?? "all") === project))
  );

  const changeRole = (m: OrgMember, next: OrgRole) => {
    if (next === "admin" && m.project === null) onPromote(m);
    else void update({ id: m.id, role: next });
  };

  return (
    <section aria-labelledby="people-title">
      <div className="mb-section-head">
        <h2 id="people-title">People{data ? ` (${people.length})` : ""}</h2>
      </div>
      <div className="mb-filters">
        <input
          type="search"
          placeholder="Search name or email"
          aria-label="Search name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          {(Object.keys(ROLE_LABEL) as OrgRole[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <select aria-label="Filter by project" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">Any project</option>
          <option value="all">Whole organisation</option>
          {org.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {isLoading && <p className="mb-empty">Loading people…</p>}
      {error && (
        <p className="mb-error" role="alert">
          {apiErrorMessage(error, "The people could not be loaded.")}{" "}
          <button type="button" className="mb-inline" onClick={refetch}>
            Try again
          </button>
        </p>
      )}
      {saveError && (
        <p className="mb-error" role="alert">
          {apiErrorMessage(saveError, "The role could not be changed.")}
        </p>
      )}
      {data && shown.length === 0 && <p className="mb-empty">Nobody matches these filters.</p>}
      <ul className="mb-list">
        {shown.map((rows) => (
          <li key={rows[0].user.id} className="mb-row">
            <div className="mb-main">
              <strong>{fullName(rows[0])}</strong>
              {fullName(rows[0]) !== rows[0].user.email && <span>{rows[0].user.email}</span>}
              {!rows[0].user.is_active && <span className="mb-tag">Email not confirmed yet</span>}
            </div>
            <ul className="mb-access">
              {rows.map((m) => (
                <li key={m.id}>
                  <span className="mb-scope">{scope(m)}</span>
                  <select
                    aria-label={`Role of ${fullName(m)} on ${scope(m)}`}
                    value={m.role}
                    disabled={isSaving}
                    onChange={(e) => changeRole(m, e.target.value as OrgRole)}
                  >
                    {(Object.keys(ROLE_LABEL) as OrgRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="mb-btn"
                    aria-label={`Remove ${fullName(m)} from ${scope(m)}`}
                    onClick={() => onRemove(m)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- page ---------- */

function MembersPage() {
  const { data: orgs = [], isLoading, error, refetch } = useGetManagedOrganisationsQuery();
  const [orgId, setOrgId] = useState<number | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [cancelInvite, { isLoading: isCancelling }] = useCancelOrgInviteMutation();
  const [removeMember, { isLoading: isRemoving }] = useRemoveOrgMemberMutation();
  const [updateMember, { isLoading: isPromoting }] = useUpdateOrgMemberMutation();
  const [actionError, setActionError] = useState("");

  const org = orgs.find((o) => o.id === orgId) ?? orgs[0];
  const close = () => setOpen(null);

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setActionError("");
    try {
      await action();
    } catch (e) {
      setActionError(apiErrorMessage(e, fallback));
    }
    close();
  };

  return (
    <main className="admin-page mb-page">
      <header className="mb-head">
        <div>
          <Link href="/main/admin" className="mb-back">
            ← Admin Hub
          </Link>
          <h1>People and invites</h1>
        </div>
        {org && (
          <div className="mb-head-actions">
            <button type="button" className="mb-btn" onClick={() => setOpen({ kind: "add" })}>
              Add existing user
            </button>
            <button type="button" className="mb-btn mb-btn-primary" onClick={() => setOpen({ kind: "invite" })}>
              Invite client
            </button>
          </div>
        )}
      </header>

      {isLoading && <p className="mb-empty">Loading…</p>}
      {error && (
        <p className="mb-error" role="alert">
          {apiErrorMessage(error, "Your organisations could not be loaded.")}{" "}
          <button type="button" className="mb-inline" onClick={refetch}>
            Try again
          </button>
        </p>
      )}
      {!isLoading && !error && !org && (
        <p className="mb-empty">
          Only admins of a whole organisation can manage people. Ask an admin of your organisation to give you that role.
        </p>
      )}

      {org && (
        <>
          {orgs.length > 1 && (
            <label className="mb-field mb-org">
              Organisation
              <select value={org.id} onChange={(e) => setOrgId(Number(e.target.value))}>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {orgs.length === 1 && <p className="mb-orgname">{org.name}</p>}
          {actionError && (
            <p className="mb-error" role="alert">
              {actionError}
            </p>
          )}
          <Invites key={`i${org.id}`} orgId={org.id} onCancel={(invite) => setOpen({ kind: "cancel", invite })} />
          <People
            key={`p${org.id}`}
            org={org}
            onRemove={(member) => setOpen({ kind: "remove", member })}
            onPromote={(member) => setOpen({ kind: "promote", member })}
          />
        </>
      )}

      {org && open?.kind === "invite" && (
        <InviteDialog
          org={org}
          initialEmail={open.email}
          initialProject={open.project}
          initialRole={open.role}
          onClose={close}
        />
      )}
      {org && open?.kind === "add" && (
        <AddUserDialog
          org={org}
          onClose={close}
          onInvite={(email, project, role) => setOpen({ kind: "invite", email, project, role })}
        />
      )}
      {open?.kind === "cancel" && (
        <ConfirmDialog
          title="Cancel this link?"
          message={`${open.invite.label || open.invite.email || open.invite.code}: nobody will be able to use this link any more. People who already joined keep their access.`}
          action="Cancel link"
          busy={isCancelling}
          onClose={close}
          onConfirm={() => run(() => cancelInvite(open.invite.id).unwrap(), "The link could not be cancelled.")}
        />
      )}
      {open?.kind === "remove" && (
        <ConfirmDialog
          title="Remove access?"
          message={`${fullName(open.member)} loses access to ${
            open.member.project_name ?? "the whole organisation"
          }. Their account is not deleted.`}
          action="Remove"
          busy={isRemoving}
          onClose={close}
          onConfirm={() => run(() => removeMember(open.member.id).unwrap(), "The person could not be removed.")}
        />
      )}
      {open?.kind === "promote" && (
        <ConfirmDialog
          title="Make admin?"
          message={`${fullName(open.member)} will be able to add and remove everyone in this organisation, including you.`}
          action="Make admin"
          busy={isPromoting}
          onClose={close}
          onConfirm={() =>
            run(() => updateMember({ id: open.member.id, role: "admin" }).unwrap(), "The role could not be changed.")
          }
        />
      )}
    </main>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <MembersPage />
    </RequireAuth>
  );
}
