"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  apiErrorMessage,
  inviteLink,
  useAddOrgMemberMutation,
  useCreateOrgInviteMutation,
  type InviteRole,
  type ManagedOrganisation,
  type OrgInvite,
  type OrgRole,
} from "@/redux/features/orgAdminApiSlice";

export const ROLE_LABEL: Record<OrgRole, string> = {
  admin: "Admin",
  manager: "Manager",
  member: "Member",
  client: "Client",
};

/* ---------- frame ---------- */

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="mb-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="mb-dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="mb-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  message,
  action,
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  action: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="mb-text">{message}</p>
      <div className="mb-actions">
        <button type="button" className="mb-btn" onClick={onClose}>
          Keep
        </button>
        <button type="button" className="mb-btn mb-btn-danger" disabled={busy} onClick={onConfirm}>
          {busy ? "Working…" : action}
        </button>
      </div>
    </Dialog>
  );
}

function ProjectSelect({
  org,
  value,
  onChange,
  allowAll,
}: {
  org: ManagedOrganisation;
  value: string;
  onChange: (value: string) => void;
  allowAll: boolean;
}) {
  return (
    <label className="mb-field">
      Project
      <select value={value} onChange={(e) => onChange(e.target.value)} required={!allowAll}>
        <option value="">{allowAll ? "All projects (whole organisation)" : "Choose a project"}</option>
        {org.projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.is_completed ? " (completed)" : ""}
          </option>
        ))}
      </select>
      {org.projects.length === 0 && <small>This organisation has no projects yet.</small>}
    </label>
  );
}

/* ---------- copy / share ---------- */

export function CopyButton({ text, label = "Copy link" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed"); // no clipboard on plain http:// addresses
    }
    setTimeout(() => setState("idle"), 2500);
  };
  return (
    <button type="button" className="mb-btn" onClick={copy}>
      <span aria-live="polite">
        {state === "copied" ? "Copied ✓" : state === "failed" ? "Select and copy it" : label}
      </span>
    </button>
  );
}

function ShareLink({ invite, orgName, onDone }: { invite: OrgInvite; orgName: string; onDone: () => void }) {
  const link = inviteLink(invite.code);
  const where = invite.project_name ? `${invite.project_name} (${orgName})` : orgName;
  const message = `You're invited to ${where} on Modelflick. Create your account here: ${link}`;
  const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);

  return (
    <>
      <p className="mb-text">
        Send this link. The promo code <strong className="mb-code">{invite.code}</strong> is filled in for them, and they
        join <strong>{where}</strong> as {ROLE_LABEL[invite.role].toLowerCase()}.
      </p>
      <input
        className="mb-link"
        readOnly
        value={link}
        aria-label="Invite link"
        onFocus={(e) => e.currentTarget.select()}
      />
      {isLocal && (
        <p className="mb-note">
          You are on localhost, so this link only works on this computer. Create the link on your live site to send it to
          a client.
        </p>
      )}
      <div className="mb-actions">
        <CopyButton text={link} />
        <a
          className="mb-btn"
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          WhatsApp
        </a>
        <a
          className="mb-btn"
          href={`mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(
            `Invitation: ${where}`
          )}&body=${encodeURIComponent(message)}`}
        >
          Email
        </a>
        <button type="button" className="mb-btn mb-btn-primary" onClick={onDone}>
          Done
        </button>
      </div>
    </>
  );
}

/* ---------- invite link ---------- */

export function InviteDialog({
  org,
  initialEmail = "",
  initialProject = "",
  initialRole = "client",
  onClose,
}: {
  org: ManagedOrganisation;
  initialEmail?: string;
  initialProject?: string;
  initialRole?: InviteRole;
  onClose: () => void;
}) {
  const onlyProject = org.projects.length === 1 ? String(org.projects[0].id) : "";
  const [role, setRole] = useState<InviteRole>(initialRole);
  const [project, setProject] = useState(initialProject || onlyProject);
  const [label, setLabel] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [maxUses, setMaxUses] = useState("1");
  const [days, setDays] = useState("14");
  const [create, { isLoading, error, data: created }] = useCreateOrgInviteMutation();

  if (created) {
    return (
      <Dialog title="Invite link ready" onClose={onClose}>
        <ShareLink invite={created} orgName={org.name} onDone={onClose} />
      </Dialog>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void create({
      orgId: org.id,
      role,
      project: project ? Number(project) : null,
      label: label.trim(),
      email: email.trim(),
      max_uses: email.trim() ? 1 : Number(maxUses),
      expires_in_days: days ? Number(days) : null,
    });
  };

  return (
    <Dialog title={`Invite to ${org.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="mb-form">
          <label className="mb-field">
            Join as
            <select value={role} onChange={(e) => setRole(e.target.value as InviteRole)}>
              <option value="client">Client</option>
              <option value="member">Member</option>
              <option value="manager">Manager</option>
            </select>
          </label>
          <ProjectSelect org={org} value={project} onChange={setProject} allowAll={role !== "client"} />
          <label className="mb-field">
            Name or note (optional)
            <input value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} placeholder="Mr. Rajagopal" />
            <small>Only admins see this.</small>
          </label>
          <label className="mb-field">
            Email (optional)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="client@example.com" />
            <small>If you fill this in, only this address can use the link.</small>
          </label>
          <label className="mb-field">
            How many people can use it
            <input
              type="number"
              min={1}
              max={200}
              required
              value={email.trim() ? "1" : maxUses}
              disabled={!!email.trim()}
              onChange={(e) => setMaxUses(e.target.value)}
            />
          </label>
          <label className="mb-field">
            Link works for
            <select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="1">1 day</option>
              <option value="7">7 days</option>
              <option value="14">14 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="">No end date</option>
            </select>
          </label>
        </div>
        {error && (
          <p className="mb-error" role="alert">
            {apiErrorMessage(error, "The link could not be created. Please try again.")}
          </p>
        )}
        <div className="mb-actions">
          <button type="button" className="mb-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="mb-btn mb-btn-primary" disabled={isLoading}>
            {isLoading ? "Creating…" : "Create link"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- existing user ---------- */

export function AddUserDialog({
  org,
  onInvite,
  onClose,
}: {
  org: ManagedOrganisation;
  /** The person has no account yet: continue with an invite link */
  onInvite: (email: string, project: string, role: InviteRole) => void;
  onClose: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("client");
  const [project, setProject] = useState(org.projects.length === 1 ? String(org.projects[0].id) : "");
  const [add, { isLoading, error }] = useAddOrgMemberMutation();

  const message = error ? apiErrorMessage(error, "The user could not be added. Please try again.") : "";
  const noAccount = message.startsWith("No user with that email");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await add({ orgId: org.id, email: email.trim(), role, project: project ? Number(project) : null }).unwrap();
      onClose();
    } catch {
      // shown below the form
    }
  };

  return (
    <Dialog title={`Add a user to ${org.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="mb-text">For people who already have a Modelflick account. They get access at once.</p>
        <div className="mb-form">
          <label className="mb-field mb-wide">
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="mb-field">
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
              <option value="client">Client</option>
              <option value="member">Member</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <ProjectSelect org={org} value={project} onChange={setProject} allowAll={role !== "client"} />
        </div>
        {role === "admin" && !project && (
          <p className="mb-note">An admin of the whole organisation can add and remove everyone, including you.</p>
        )}
        {message && (
          <p className="mb-error" role="alert">
            {noAccount ? "Nobody has an account with this email yet." : message}{" "}
            {noAccount && role !== "admin" && (
              <button type="button" className="mb-inline" onClick={() => onInvite(email.trim(), project, role)}>
                Create an invite link instead
              </button>
            )}
          </p>
        )}
        <div className="mb-actions">
          <button type="button" className="mb-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="mb-btn mb-btn-primary" disabled={isLoading}>
            {isLoading ? "Adding…" : "Add user"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
