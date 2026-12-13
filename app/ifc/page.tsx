"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import "./ifc.css";
import "./ifc-mobile.css";

const IfcViewer = dynamic(() => import("./IfcViewer"), { ssr: false });

async function fetchWithProgress(url: string, onPct: (p: number | null) => void) {
  const res = await fetch(url);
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

export default function IfcPage() {
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState(0);
  const [download, setDownload] = useState<{ pct: number | null } | null>(null);
  const [error, setError] = useState("");

  const open = (next: File) => {
    setError("");
    setFile(next);
    setVersion((v) => v + 1);
  };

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
        {file && <span className="ifc-meta">{file.name} · {(file.size / 1048576).toFixed(1)} MB</span>}
        {error && <span className="ifc-error">{error}</span>}
      </div>

      <div className="ifc-stage">
        {file ? (
          <IfcViewer key={version} file={file} />
        ) : (
          <div className="ifc-empty">Open an IFC file or load the sample model to begin.</div>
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