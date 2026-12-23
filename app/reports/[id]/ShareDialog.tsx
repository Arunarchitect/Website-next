"use client";

/* Who can read a report: clients after signing in, and anyone holding the guest link.
 * Only owners, admins and managers get here.
 */

import { useState } from "react";
import { apiFetch, type Report } from "../api";
import { Icon, Modal, Spinner, useToast } from "../ui";
import { copyText } from "./ReportJsonTool";

export default function ShareDialog({
  report,
  onChange,
  onClose,
}: {
  report: Report;
  onChange: (patch: Partial<Report>) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<"clients" | "guest" | null>(null);
  const shared = report.shared_with_clients;
  const audience = report.project_name
    ? `Clients of ${report.project_name} and of ${report.organisation_name}`
    : `Clients of ${report.organisation_name}`;
  const guestUrl = report.guest_token
    ? `${window.location.origin}/reports/shared/${report.guest_token}`
    : null;

  const copy = async (url: string) => {
    const ok = await copyText(url);
    toast(ok ? "Link copied" : "Couldn't copy the link.", ok ? "success" : "error");
  };

  const setShared = async (value: boolean) => {
    setBusy("clients");
    const res = await apiFetch(`/docs/${report.id}/`, {
      method: "PATCH",
      body: JSON.stringify({ shared_with_clients: value }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) return toast("Couldn't change client access. Try again.", "error");
    onChange({ shared_with_clients: value });
    toast(value ? "Shared with clients" : "Clients can no longer open this report", "success");
  };

  const setGuest = async (on: boolean) => {
    if (
      !on &&
      !window.confirm(
        "Revoke this guest link? Anyone who has it loses access right away. This can't be undone, but you can create a new link.",
      )
    )
      return;
    setBusy("guest");
    const res = await apiFetch(`/docs/${report.id}/guest_link/`, {
      method: on ? "POST" : "DELETE",
    }).catch(() => null);
    const data = on && res?.ok ? await res.json().catch(() => null) : null;
    setBusy(null);
    if (!res?.ok || (on && !data?.guest_token))
      return toast("Couldn't change the guest link. Try again.", "error");
    onChange({ guest_token: on ? data.guest_token : null });
    toast(on ? "Guest link created" : "Guest link revoked", "success");
  };

  return (
    <Modal
      title="Share report"
      busy={!!busy}
      onClose={onClose}
      footer={
        <button className="rp-btn rp-primary" onClick={onClose} disabled={!!busy}>
          Done
        </button>
      }
    >
      <div className="rp-modal-body">
        <section className="rp-share">
          <h3>Guest link</h3>
          <p>
            {guestUrl
              ? "Anyone with this link can read and download the report without signing in. They see edits as soon as they are saved."
              : "Create a link that opens the report without signing in. Guests can read and download it, but not edit it."}
          </p>
          {guestUrl ? (
            <>
              <input
                className="rp-control"
                readOnly
                value={guestUrl}
                aria-label="Guest link"
                onFocus={(e) => e.target.select()}
              />
              <div className="rp-share-actions">
                <button className="rp-btn rp-primary" onClick={() => copy(guestUrl)} disabled={!!busy}>
                  <Icon name="copy" /> Copy guest link
                </button>
                <button className="rp-btn rp-danger-text" onClick={() => setGuest(false)} disabled={!!busy}>
                  {busy === "guest" && <Spinner />} Revoke link
                </button>
              </div>
            </>
          ) : (
            <button className="rp-btn rp-primary" onClick={() => setGuest(true)} disabled={!!busy}>
              {busy === "guest" ? <Spinner /> : <Icon name="link" />} Create guest link
            </button>
          )}
        </section>

        <section className="rp-share">
          <h3>Clients with an account</h3>
          <p>
            {shared
              ? `${audience} can read and download this report after signing in.`
              : `${audience} can't open this report yet.`}
          </p>
          <div className="rp-share-actions">
            {shared && (
              <button
                className="rp-btn"
                onClick={() => copy(`${window.location.origin}/reports/${report.id}`)}
                disabled={!!busy}
              >
                <Icon name="copy" /> Copy sign-in link
              </button>
            )}
            <button className="rp-btn" onClick={() => setShared(!shared)} disabled={!!busy}>
              {busy === "clients" && <Spinner />} {shared ? "Stop sharing" : "Share with clients"}
            </button>
          </div>
        </section>
      </div>
    </Modal>
  );
}
