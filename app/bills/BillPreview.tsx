"use client";
// app/bills/BillPreview.tsx — inline PDF preview of a bill (no download).
// The PDF is fetched with the auth token and shown from a blob URL.
import { useEffect, useState } from "react";
import * as api from "./billsApi";
import { C } from "../feecalc/feeCalcTypes";
import { Msg, Skeleton, errText } from "./ui";

export default function BillPreview({ billId, version, height = 720 }: {
  billId: number;
  /** change this to reload the preview (e.g. after signing / regenerating) */
  version?: string;
  height?: number;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    setUrl(null); setErr(null);
    api.billPdfUrl(billId)
      .then((u) => { made = u; if (alive) setUrl(u); else URL.revokeObjectURL(u); })
      .catch((e) => alive && setErr(errText(e)));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [billId, version]);

  return (
    <div style={{ marginTop: 10 }}>
      {err && <Msg>{err}</Msg>}
      {!err && !url && <Skeleton h={height} r={8} />}
      {url && (
        <iframe
          title={`Bill ${billId} preview`}
          src={`${url}#toolbar=0&navpanes=0&view=FitH`}
          style={{ width: "100%", height, border: `1px solid ${C.border}`, borderRadius: 8, background: C.surface }}
        />
      )}
    </div>
  );
}
