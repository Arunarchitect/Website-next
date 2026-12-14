"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { guestLinksPdf, saveBlob, shareText } from "./guestLinksPdf";
import type { ShareItem } from "./guestLinksPdf";

export default function ShareLinksPanel({
  items,
  flash,
  onClose,
}: {
  items: ShareItem[];
  flash: (msg: string) => void;
  onClose: () => void;
}) {
  const [message, setMessage] = useState(
    items.length === 1 ? "View-only link to the IFC model:" : "View-only links to the IFC models:",
  );
  const [canShare, setCanShare] = useState(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }); // the panel sits above the list
  }, []);
  const text = useMemo(() => shareText(message, items), [message, items]);
  const box = useRef<HTMLTextAreaElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      flash("Links copied");
    } catch {
      box.current?.select();
      flash("Press Ctrl+C to copy the selected text");
    }
  }

  // Phone/desktop share sheet (WhatsApp, Mail, ...)
  async function nativeShare() {
    try {
      await navigator.share({ title: "IFC model links", text });
    } catch {
      /* cancelled */
    }
  }

  return (
    <section ref={panel} className="ifm-upload ifm-share" aria-label="Guest links">
      <p>
        <strong>
          {items.length === 1 ? `Link for ${items[0].name} is ready.` : `${items.length} guest links ready.`}
        </strong>{" "}
        Guests can view but not download.
      </p>
      <label className="ifm-field">
        Message (optional)
        <input value={message} onChange={(e) => setMessage(e.target.value)} />
      </label>
      <label className="ifm-field">
        Text to share
        <textarea ref={box} readOnly value={text} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <div className="ifm-upload-go">
        {canShare && (
          <button type="button" className="ifm-btn primary" onClick={nativeShare}>
            Share…
          </button>
        )}
        <button type="button" className={canShare ? "ifm-btn" : "ifm-btn primary"} onClick={copy}>
          Copy text
        </button>
        <button
          type="button"
          className="ifm-btn"
          onClick={() => saveBlob("modelflick-guest-links.pdf", guestLinksPdf(message, items))}
        >
          Download PDF
        </button>
        <button type="button" className="ifm-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}