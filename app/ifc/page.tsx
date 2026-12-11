"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

const IfcViewer = dynamic(() => import("./IfcViewer"), { ssr: false });

export default function IfcPage() {
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState(0);

  const open = (next: File) => {
    setFile(next);
    setVersion((v) => v + 1);
  };

  const loadSample = async () => {
    const res = await fetch("/models/test.ifc");
    if (!res.ok) return alert("Could not fetch the sample file");
    const blob = await res.blob();
    open(new File([blob], "test.ifc"));
  };

  return (
    <main style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
      <div style={{ padding: 12, display: "flex", gap: 12, flexWrap: "wrap" }}>
        <label>
          Open IFC file{" "}
          <input
            type="file"
            accept=".ifc"
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (next) open(next);
            }}
          />
        </label>
        <button onClick={loadSample}>Load sample model</button>
      </div>
      {file && <IfcViewer key={version} file={file} />}
    </main>
  );
}