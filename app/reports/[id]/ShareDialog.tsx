"use client";

/* Turns client access to a report on or off (owner, admins and managers only). */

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
  onChange: (shared: boolean) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const shared = report.shared_with_clients;
  const audience = report.project_name
    ? `Clients of ${report.project_name} and of ${report.organisation_name}`
    : `Clients of ${report.organisation_name}`;

  const setShared = async (value: boolean) => {
    setBusy(true);
    const res = await apiFetch(`/docs/${report.id}/`, {
      method: "PATCH",
      body: JSON.stringify({ shared_with_clients: value }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast("Couldn't change client access. Try again.", "error");
    onChange(value);
    toast(value ? "Shared with clients" : "Clients can no longer open this report", "success");
  };

  const copyLink = async () => {
    const ok = await copyText(`${window.location.origin}/reports/${report.id}`);
    toast(ok ? "Link copied" : "Couldn't copy the link.", ok ? "success" : "error");
  };

  return (
    <Modal
      title="Client access"
      busy={busy}
      onClose={onClose}
      footer={
        shared ? (
          <>
            <button className="rp-btn" onClick={() => setShared(false)} disabled={busy}>
              {busy && <Spinner />} Stop sharing
            </button>
            <button className="rp-btn rp-primary" onClick={copyLink} disabled={busy}>
              <Icon name="copy" /> Copy link
            </button>
          </>
        ) : (
          <>
            <button className="rp-btn" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="rp-btn rp-primary" onClick={() => setShared(true)} disabled={busy}>
              {busy && <Spinner />} Share with clients
            </button>
          </>
        )
      }
    >
      <div className="rp-modal-body">
        <p style={{ margin: 0 }}>
          {shared
            ? `${audience} can read and download this report after signing in. They see edits as soon as they are saved.`
            : `${audience} will be able to read and download this report after signing in. They can't edit it.`}
        </p>
      </div>
    </Modal>
  );
}
