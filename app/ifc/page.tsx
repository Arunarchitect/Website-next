"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ifcEndpoints } from "./loadModel";
import { setPendingFile } from "./fileStore";
import "./ifc.css";
import "./ifc-mobile.css";

const IfcViewer = dynamic(() => import("./IfcViewer"), { ssr: false });

async function fetchWithProgress(
  url: string,
  onPct: (p: number | null) => void,
  init?: RequestInit,
) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body?.getReader();
  if (!reader || !total) {
    onPct(null); // size unknown: show an indeterminate bar
    return res.blob();
  }
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onPct((got / total) * 100);
  }
  return new Blob(chunks as BlobPart[]);
}

function IfcPageInner() {
  const sp = useSearchParams();
  const model = sp.get("model");
  const guest = sp.get("guest");

  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState(0);
  const [download, setDownload] = useState<{ pct: number | null } | null>(null);
  const [error, setError] = useState("");

  const open = (next: File) => {
    setError("");
    setFile(next);
    setVersion((v) => v + 1);
  };

  // Opened from the models list (?model=<id>) or from a guest link (?guest=<code>).
  useEffect(() => {
    if (!model && !guest) return;
    const ctrl = new AbortController();
    (async () => {
      setError("");
      setDownload({ pct: 0 });
      try {
        const { metaUrl, fileUrl, init } = ifcEndpoints({ model, guest }, ctrl.signal);
        const metaRes = await fetch(metaUrl, init);
        if (!metaRes.ok) {
          throw new Error(
            metaRes.status === 404
              ? "Model not found, or you do not have access."
              : metaRes.status === 401
                ? "Sign in to open this model."
                : "Could not load the model.",
          );
        }
        const meta = (await metaRes.json()) as { name: string };
        const blob = await fetchWithProgress(fileUrl, (pct) => setDownload({ pct }), init);
        if (ctrl.signal.aborted) return;
        const name = /\.ifc$/i.test(meta.name) ? meta.name : `${meta.name}.ifc`;
        setFile(new File([blob], name));
        setVersion((v) => v + 1);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError((e as Error).message);
      } finally {
        if (!ctrl.signal.aborted) setDownload(null);
      }
    })();
    return () => ctrl.abort();
  }, [model, guest]);

  const loadSample = async () => {
    setError("");
    setDownload({ pct: 0 });
    try {
      const blob = await fetchWithProgress("/models/test.ifc", (pct) => setDownload({ pct }));
      open(new File([blob], "test.ifc"));
    } catch {
      setError("Could not download the sample model.");
    } finally {
      setDownload(null);
    }
  };

  return (
    <main className="ifc-page">
      <div className="ifc-topbar">
        {model && (
          <Link className="ifc-btn" href="/ifcmodels">
            All models
          </Link>
        )}
        {/* Guests only view: no picker, no sample */}
        {!guest && (
          <>
            <label className="ifc-btn primary ifc-file">
              Open IFC file
              <input
                type="file"
                accept=".ifc"
                onChange={(e) => {
                  const next = e.target.files?.[0];
                  if (next) open(next);
                  e.target.value = "";
                }}
              />
            </label>
            <button className="ifc-btn" onClick={loadSample} disabled={!!download}>
              Sample model
            </button>
          </>
        )}
        {file && (
          <Link
            className="ifc-btn"
            href={`/ifc/dashboard${model ? `?model=${model}` : guest ? `?guest=${guest}` : ""}`}
            onClick={() => setPendingFile(file)}
          >
            Space dashboard
          </Link>
        )}
        {file && <span className="ifc-meta">{file.name} · {(file.size / 1048576).toFixed(1)} MB</span>}
        {error && <span className="ifc-error">{error}</span>}
      </div>

      <div className="ifc-stage">
        {file ? (
          <IfcViewer key={version} file={file} />
        ) : (
          <div className="ifc-empty">
            {model || guest
              ? "Loading model…"
              : "Open an IFC file or load the sample model to begin."}
          </div>
        )}
        {download && (
          <div className="ifc-overlay">
            <div className="ifc-spinner" />
            <div>Downloading model…</div>
            <div className="ifc-bar">
              <div
                className={`ifc-bar-fill ${download.pct === null ? "indeterminate" : ""}`}
                style={{ width: `${download.pct ?? 40}%` }}
              />
            </div>
            {download.pct !== null && <div className="ifc-meta">{Math.round(download.pct)}%</div>}
          </div>
        )}
      </div>
    </main>
  );
}

// useSearchParams needs a Suspense boundary for `next build`.
export default function IfcPage() {
  return (
    <Suspense fallback={null}>
      <IfcPageInner />
    </Suspense>
  );
}