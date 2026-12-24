"use client";

/* The finished report. Used by /reports/<id> (signed in) and /reports/shared/<token>
 * (guest link, no account; only reading and downloading).
 */

import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import Link from "next/link";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { apiFetch, downloadReport, type ExportFormat, type Report } from "../api";
import { Icon, Menu, Spinner, ToastProvider, useToast } from "../ui";
import { headingText, readerMarkdown } from "./readerMarkdown";
import ShareDialog from "./ShareDialog";
import { remarkTextColor } from "./textColor";
import "../reports.css";

const REMARK = [remarkGfm, remarkTextColor];

const COMPONENTS: Components = {
  // spans, not <figure>: Markdown puts images inside a <p>
  img: ({ src, alt }) => (
    <span className="rp-fig">
      <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noreferrer" title="Open full size">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt ?? ""} />
      </a>
      {alt && alt !== "Pasted image" && <span className="rp-figcap">{alt}</span>}
    </span>
  ),
};

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

type Props = {
  path: string; // API path of the report
  guest?: boolean;
};

export default function ReportReader(props: Props) {
  return (
    <div className={props.guest ? "rp rp-guest" : "rp"}>
      <ToastProvider>
        <Reader {...props} />
      </ToastProvider>
    </div>
  );
}

function Reader({ path, guest = false }: Props) {
  const toast = useToast();

  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<{ msg: string; signIn?: boolean } | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch(`${path}/`);
        if (cancelled) return;
        if (res.status === 401) return setError({ msg: "Sign in to read this report.", signIn: true });
        if (res.status === 403 || res.status === 404)
          return setError({
            msg: guest
              ? "This link doesn't work any more. Ask the person who sent it for a new one."
              : "This report doesn't exist, or it hasn't been shared with you.",
          });
        if (!res.ok) return setError({ msg: `Couldn't load the report (${res.status}). Try again later.` });
        const data: Report = await res.json();
        if (!cancelled) setReport(data);
      } catch {
        if (!cancelled) setError({ msg: "Couldn't reach the server." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path, guest]);

  const sections = useMemo(
    () =>
      [...(report?.sections ?? [])]
        .sort((a, b) => a.order - b.order || a.id - b.id)
        .filter((s) => s.content.trim())
        .map((s) => ({
          id: s.id,
          heading: headingText(s.content) || s.title || "Untitled",
          body: readerMarkdown(s.content),
        })),
    [report],
  );

  const urlTransform = useCallback(
    (url: string) => report?.images.find((i) => `img:${i.id}` === url)?.url ?? defaultUrlTransform(url),
    [report],
  );

  // open links such as /reports/3#section-12 at the right place once the text is loaded
  useEffect(() => {
    if (sections.length && window.location.hash)
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [sections]);

  // highlight the section being read in the contents list
  useEffect(() => {
    if (!sections.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setActiveId(Number(hit.target.id.replace("section-", "")));
      },
      { rootMargin: "-20% 0px -75% 0px" },
    );
    sections.forEach((s) => {
      const el = document.getElementById(`section-${s.id}`);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [sections]);

  // contents link: close the list on small screens, then scroll smoothly to the section
  const goTo = (e: MouseEvent<HTMLAnchorElement>, sectionId: number) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return; // open in a new tab as usual
    const el = document.getElementById(`section-${sectionId}`);
    if (!el) return;
    e.preventDefault();
    e.currentTarget.closest("details")?.removeAttribute("open");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    window.history.replaceState(null, "", `#section-${sectionId}`);
  };

  const download = async (fmt: ExportFormat) => {
    if (!report) return;
    setExporting(fmt);
    try {
      await downloadReport(path, report.title, fmt);
    } catch {
      toast("Couldn't prepare the download. Try again.", "error");
    } finally {
      setExporting(null);
    }
  };

  if (error)
    return (
      <div className="rp-state">
        <p>{error.msg}</p>
        {!guest && (
          <Link href={error.signIn ? "/auth/login" : "/reports"} className="rp-btn">
            {error.signIn ? "Sign in" : "Back to reports"}
          </Link>
        )}
      </div>
    );

  if (!report)
    return (
      <div className="rp-state">
        <Spinner /> Loading report…
      </div>
    );

  const contents = (
    <ol className="rp-toc">
      {sections.map((s) => (
        <li key={s.id}>
          <a
            href={`#section-${s.id}`}
            aria-current={s.id === activeId ? "true" : undefined}
            onClick={(e) => goTo(e, s.id)}
          >
            {s.heading}
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <div className="rp-reader">
      <div className="rp-reader-bar">
        {!guest && (
          <Link href="/reports" className="rp-back">
            <Icon name="arrow-left" /> Reports
          </Link>
        )}
        <div className="rp-topbar-actions">
          {report.can_manage && (
            <button className="rp-btn" onClick={() => setSharing(true)}>
              <Icon name="users" /> {report.shared_with_clients || report.guest_token ? "Shared" : "Share"}
            </button>
          )}
          <Menu
            label={exporting ? "Preparing…" : "Download"}
            icon="download"
            disabled={!!exporting || !sections.length}
          >
            <button className="rp-menu-item" role="menuitem" onClick={() => download("pdf")}>
              PDF
            </button>
            <button className="rp-menu-item" role="menuitem" onClick={() => download("docx")}>
              Word (.docx)
            </button>
          </Menu>
          {!guest && report.can_edit !== false && (
            <Link href={`/reports/${report.id}/edit`} className="rp-btn rp-primary">
              <Icon name="pencil" /> Edit
            </Link>
          )}
        </div>
      </div>

      <header className="rp-cover">
        <h1>{report.title}</h1>
        <p>
          {report.project_name && <span>{report.project_name}</span>}
          <span>{report.organisation_name}</span>
          <span>{longDate(report.updated_at)}</span>
        </p>
      </header>

      {sections.length === 0 ? (
        <div className="rp-state">
          <p>Nothing has been written in this report yet.</p>
        </div>
      ) : (
        <div className={sections.length > 1 ? "rp-read-body" : undefined}>
          {sections.length > 1 && (
            <>
              <nav className="rp-toc-side" aria-label="Contents">
                <h2>Contents</h2>
                {contents}
              </nav>
              <details className="rp-toc-top">
                <summary>
                  Contents <Icon name="chevron-down" />
                </summary>
                {contents}
              </details>
            </>
          )}
          <article className="rp-doc rp-doc-read" data-align={report.text_align}>
            {sections.map((s) => (
              <section key={s.id} id={`section-${s.id}`}>
                <ReactMarkdown remarkPlugins={REMARK} urlTransform={urlTransform} components={COMPONENTS}>
                  {s.body}
                </ReactMarkdown>
              </section>
            ))}
          </article>
        </div>
      )}

      {sharing && (
        <ShareDialog
          report={report}
          onChange={(patch) => setReport((r) => (r ? { ...r, ...patch } : r))}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  );
}
